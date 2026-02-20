// Sonar Scan Circuit
//
// Proves the count of ship cells in a rectangular region,
// without revealing which cells contain ships.
//
// This is the novel ZK-native mechanic - impossible without ZK proofs.
// The defender proves "there are N ships in this area" without revealing positions.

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
    board: [Field; 64],       // Private: full board
    salt: Field,              // Private: commitment salt

    board_hash: pub Field,    // Public: Poseidon2(board || salt)
    x1: pub u32,              // Public: region left col (inclusive)
    y1: pub u32,              // Public: region top row (inclusive)
    x2: pub u32,              // Public: region right col (inclusive)
    y2: pub u32,              // Public: region bottom row (inclusive)
    count: pub u32,           // Public: claimed ship cell count in region
) {
    // 1. Verify board hash commitment
    let computed_hash = compute_board_hash(board, salt);
    assert(computed_hash == board_hash, "Board hash mismatch");

    // 2. Verify region bounds
    assert(x1 <= x2, "x1 must be <= x2");
    assert(y1 <= y2, "y1 must be <= y2");
    assert(x2 < 8, "x2 out of bounds");
    assert(y2 < 8, "y2 out of bounds");

    // 3. Count ship cells in the rectangular region
    // We iterate over the entire board and use conditional counting
    let mut actual_count: u32 = 0;
    for row in 0..8 {
        for col in 0..8 {
            let in_region = (row >= y1) & (row <= y2) & (col >= x1) & (col <= x2);
            let idx = row * 8 + col;
            if in_region & (board[idx] == 1) {
                actual_count += 1;
            }
        }
    }

    // 4. Assert count matches claimed count
    assert(actual_count == count, "Ship count does not match claimed count");
}

#[test]
fn test_sonar_scan_finds_ships() {
    let mut board: [Field; 64] = [0; 64];
    // Place ship at row 0, cols 0-4 (horizontal, size 5)
    for i in 0..5 { board[i] = 1; }
    // Place ship at row 2, cols 2-4 (horizontal, size 3)
    for i in 0..3 { board[16 + 2 + i] = 1; }

    let salt = 42;
    let board_hash = compute_board_hash(board, salt);

    // Scan region (0,0)-(4,2): should find 3 cells from ship1 (cols 0-2) + 0 from ship2
    // Row 0: cols 0,1,2 are ship = 3
    // Row 1: no ships
    // Row 2: cols 2,3,4 are ship but only col 2 is in region (x2=4 wait..)
    // Let's scan (0,0) to (4,2) = cols 0-4, rows 0-2
    // Row 0: cols 0,1,2,3,4 -> 5 cells
    // Row 1: 0
    // Row 2: cols 2,3,4 -> 3 cells
    // Total = 8
    main(board, salt, board_hash, 0, 0, 4, 2, 8);
}

#[test]
fn test_sonar_scan_empty_region() {
    let mut board: [Field; 64] = [0; 64];
    // Place ship at row 0, cols 0-4
    for i in 0..5 { board[i] = 1; }

    let salt = 42;
    let board_hash = compute_board_hash(board, salt);

    // Scan region rows 5-7, cols 5-7 - no ships
    main(board, salt, board_hash, 5, 5, 7, 7, 0);
}

#[test]
fn test_sonar_single_cell() {
    let mut board: [Field; 64] = [0; 64];
    board[0] = 1; // ship at (0,0)

    let salt = 42;
    let board_hash = compute_board_hash(board, salt);

    // Scan single cell (0,0)
    main(board, salt, board_hash, 0, 0, 0, 0, 1);
}

#[test(should_fail_with = "Ship count does not match claimed count")]
fn test_sonar_wrong_count() {
    let mut board: [Field; 64] = [0; 64];
    board[0] = 1;

    let salt = 42;
    let board_hash = compute_board_hash(board, salt);

    // Claim 0 ships at (0,0) but there's 1
    main(board, salt, board_hash, 0, 0, 0, 0, 0);
}
