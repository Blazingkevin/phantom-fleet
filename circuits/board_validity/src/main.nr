// Board Validity Circuit
//
// Proves that a board is a valid Battleship configuration:
// - 5 ships of sizes 5, 4, 3, 3, 2 (17 total cells)
// - Ships placed horizontally or vertically (no diagonal)
// - No overlaps
// - All within 8x8 bounds
// - Poseidon2 hash matches the on-chain commitment
//
// Ship encoding: each ship = [start_row, start_col, is_horizontal, length]
// is_horizontal: 1 = horizontal (extends along cols), 0 = vertical (extends along rows)

// Custom Poseidon2 sponge
global RATE: u32 = 3;

struct Poseidon2Sponge {
    cache: [Field; 3],
    state: [Field; 4],
    cache_size: u32,
    squeeze_mode: bool,
}

impl Poseidon2Sponge {
    fn new(iv: Field) -> Self {
        let mut state = [0; 4];
        state[RATE] = iv;
        Poseidon2Sponge { cache: [0; 3], state, cache_size: 0, squeeze_mode: false }
    }

    fn perform_duplex(&mut self) {
        for i in 0..RATE {
            if i < self.cache_size {
                self.state[i] += self.cache[i];
            }
        }
        self.state = std::hash::poseidon2_permutation(self.state, 4);
    }

    fn absorb(&mut self, input: Field) {
        if self.squeeze_mode {
            self.squeeze_mode = false;
            self.cache_size = 0;
        }
        if self.cache_size == RATE {
            self.perform_duplex();
            self.cache[0] = input;
            self.cache_size = 1;
        } else {
            self.cache[self.cache_size] = input;
            self.cache_size += 1;
        }
    }

    fn squeeze(&mut self) -> Field {
        if !self.squeeze_mode {
            self.squeeze_mode = true;
            self.perform_duplex();
        }
        self.state[0]
    }

    fn hash<let N: u32>(input: [Field; N], message_size: u32) -> Field {
        let iv: Field = (message_size as Field) * 18446744073709551616;
        let mut sponge = Poseidon2Sponge::new(iv);
        for i in 0..N {
            sponge.absorb(input[i]);
        }
        if message_size != N {
            sponge.absorb(1);
        }
        sponge.squeeze()
    }
}

fn compute_board_hash(board: [Field; 64], salt: Field) -> Field {
    let mut preimage: [Field; 65] = [0; 65];
    for i in 0..64 {
        preimage[i] = board[i];
    }
    preimage[64] = salt;
    Poseidon2Sponge::hash(preimage, 65)
}

fn main(
    board: [Field; 64],       // Private: full board (0=water, 1=ship)
    salt: Field,              // Private: commitment salt

    // Ship definitions (private) - [start_row, start_col, is_horizontal, length]
    ship1: pub [u32; 4],      // size 5
    ship2: pub [u32; 4],      // size 4
    ship3: pub [u32; 4],      // size 3
    ship4: pub [u32; 4],      // size 3
    ship5: pub [u32; 4],      // size 2

    board_hash: pub Field,    // Public: Poseidon2(board || salt)
) {
    // 1. Verify board hash commitment
    let computed_hash = compute_board_hash(board, salt);
    assert(computed_hash == board_hash, "Board hash mismatch");

    // 2. Verify each board cell is 0 or 1
    let mut total_cells: u32 = 0;
    for i in 0..64 {
        assert((board[i] == 0) | (board[i] == 1), "Board cell must be 0 or 1");
        if board[i] == 1 {
            total_cells += 1;
        }
    }

    // 3. Total ship cells must be 17 (5+4+3+3+2)
    assert(total_cells == 17, "Total ship cells must be 17");

    // 4. Verify ship sizes
    let expected_sizes: [u32; 5] = [5, 4, 3, 3, 2];
    let ships: [[u32; 4]; 5] = [ship1, ship2, ship3, ship4, ship5];

    for s in 0..5 {
        assert(ships[s][3] == expected_sizes[s], "Ship size mismatch");
    }

    // 5. Mark cells occupied by each ship in a derived grid, verify against board
    let mut derived: [Field; 64] = [0; 64];

    for s in 0..5 {
        let row = ships[s][0];
        let col = ships[s][1];
        let is_h = ships[s][2]; // 1=horizontal, 0=vertical
        let len = ships[s][3];

        // Direction must be 0 or 1
        assert((is_h == 0) | (is_h == 1), "Direction must be 0 or 1");

        // Bounds check
        if is_h == 1 {
            assert(row < 8, "Ship row out of bounds");
            assert(col + len <= 8, "Ship extends beyond board (horizontal)");
        } else {
            assert(col < 8, "Ship col out of bounds");
            assert(row + len <= 8, "Ship extends beyond board (vertical)");
        }

        // Mark cells - use compile-time max iterations (5 = max ship length)
        for i in 0..5 {
            if i < len {
                let mut r = row;
                let mut c = col;
                if is_h == 1 {
                    c = col + i;
                } else {
                    r = row + i;
                }
                let idx = r * 8 + c;
                // Check no overlap (cell not already occupied by another ship)
                assert(derived[idx] == 0, "Ship overlap detected");
                derived[idx] = 1;
            }
        }
    }

    // 6. Verify derived grid matches the actual board
    for i in 0..64 {
        assert(board[i] == derived[i], "Board does not match ship placements");
    }
}

#[test]
fn test_valid_board() {
    // Standard placement:
    // Ship 1 (size 5): row 0, col 0, horizontal
    // Ship 2 (size 4): row 1, col 0, horizontal
    // Ship 3 (size 3): row 2, col 0, horizontal
    // Ship 4 (size 3): row 3, col 0, horizontal
    // Ship 5 (size 2): row 4, col 0, horizontal
    let mut board: [Field; 64] = [0; 64];

    // Ship 1: (0,0)-(0,4)
    for i in 0..5 { board[i] = 1; }
    // Ship 2: (1,0)-(1,3)
    for i in 0..4 { board[8 + i] = 1; }
    // Ship 3: (2,0)-(2,2)
    for i in 0..3 { board[16 + i] = 1; }
    // Ship 4: (3,0)-(3,2)
    for i in 0..3 { board[24 + i] = 1; }
    // Ship 5: (4,0)-(4,1)
    for i in 0..2 { board[32 + i] = 1; }

    let salt = 99999;
    let board_hash = compute_board_hash(board, salt);

    main(
        board, salt,
        [0, 0, 1, 5],  // ship1
        [1, 0, 1, 4],  // ship2
        [2, 0, 1, 3],  // ship3
        [3, 0, 1, 3],  // ship4
        [4, 0, 1, 2],  // ship5
        board_hash,
    );
}

#[test]
fn test_vertical_ships() {
    let mut board: [Field; 64] = [0; 64];

    // Ship 1 (size 5): col 0, rows 0-4, vertical
    for i in 0..5 { board[i * 8] = 1; }
    // Ship 2 (size 4): col 1, rows 0-3, vertical
    for i in 0..4 { board[i * 8 + 1] = 1; }
    // Ship 3 (size 3): col 2, rows 0-2, vertical
    for i in 0..3 { board[i * 8 + 2] = 1; }
    // Ship 4 (size 3): col 3, rows 0-2, vertical
    for i in 0..3 { board[i * 8 + 3] = 1; }
    // Ship 5 (size 2): col 4, rows 0-1, vertical
    for i in 0..2 { board[i * 8 + 4] = 1; }

    let salt = 77777;
    let board_hash = compute_board_hash(board, salt);

    main(
        board, salt,
        [0, 0, 0, 5],
        [0, 1, 0, 4],
        [0, 2, 0, 3],
        [0, 3, 0, 3],
        [0, 4, 0, 2],
        board_hash,
    );
}

#[test(should_fail_with = "Ship overlap detected")]
fn test_overlapping_ships() {
    let mut board: [Field; 64] = [0; 64];
    // Create a board with 17 cells but ships that overlap:
    // Ship1 (5): row 0, cols 0-4
    for i in 0..5 { board[i] = 1; }
    // Ship2 (4): row 1, cols 0-3
    for i in 0..4 { board[8 + i] = 1; }
    // Ship3 (3): row 2, cols 0-2
    for i in 0..3 { board[16 + i] = 1; }
    // Ship4 (3): row 3, cols 0-2
    for i in 0..3 { board[24 + i] = 1; }
    // Ship5 (2): row 4, cols 0-1
    for i in 0..2 { board[32 + i] = 1; }

    let salt = 11111;
    let board_hash = compute_board_hash(board, salt);

    // Ship2 overlaps with ship1 at row 0
    main(
        board, salt,
        [0, 0, 1, 5],
        [0, 0, 1, 4],  // overlaps with ship1!
        [2, 0, 1, 3],
        [3, 0, 1, 3],
        [4, 0, 1, 2],
        board_hash,
    );
}
