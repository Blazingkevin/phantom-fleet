// Hit/Miss Circuit
//
// Proves whether a shot at (x, y) is a hit or miss on a committed board,
// without revealing the full board.
//
// Private inputs: board (64 cells), salt
// Public inputs: board_hash, x, y, result (1=hit, 0=miss)

// Custom Poseidon2 sponge using the public permutation function.
// Mirrors the stdlib Poseidon2 sponge (RATE=3, state=[Field;4])
// but calls std::hash::poseidon2_permutation which IS public in beta.9.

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

// Board hash computation

fn compute_board_hash(board: [Field; 64], salt: Field) -> Field {
    let mut preimage: [Field; 65] = [0; 65];
    for i in 0..64 {
        preimage[i] = board[i];
    }
    preimage[64] = salt;
    Poseidon2Sponge::hash(preimage, 65)
}

// Main circuit

fn main(
    board: [Field; 64],       // Private: full board (0=water, 1=ship)
    salt: Field,              // Private: commitment salt

    board_hash: pub Field,    // Public: Poseidon2(board || salt)
    x: pub u32,               // Public: shot column (0-7)
    y: pub u32,               // Public: shot row (0-7)
    result: pub Field,        // Public: 1=hit, 0=miss
) {
    // 1. Verify board hash commitment
    let computed_hash = compute_board_hash(board, salt);
    assert(computed_hash == board_hash, "Board hash mismatch");

    // 2. Verify coordinates in bounds
    assert(x < 8, "x out of bounds");
    assert(y < 8, "y out of bounds");

    // 3. Look up the cell and verify result
    let idx = y * 8 + x;
    assert(board[idx] == result, "Result does not match board cell");
}

#[test]
fn test_hit() {
    let mut board: [Field; 64] = [0; 64];
    // Place ship at row 0, cols 0-4
    for i in 0..5 { board[i] = 1; }

    let salt = 42;
    let board_hash = compute_board_hash(board, salt);

    // Shot at (2, 0) should be a hit
    main(board, salt, board_hash, 2, 0, 1);
}

#[test]
fn test_miss() {
    let mut board: [Field; 64] = [0; 64];
    // Place ship at row 0, cols 0-4
    for i in 0..5 { board[i] = 1; }

    let salt = 42;
    let board_hash = compute_board_hash(board, salt);

    // Shot at (0, 1) should be a miss (row 1, col 0 = no ship)
    main(board, salt, board_hash, 0, 1, 0);
}

#[test(should_fail_with = "Result does not match board cell")]
fn test_wrong_result() {
    let mut board: [Field; 64] = [0; 64];
    for i in 0..5 { board[i] = 1; }

    let salt = 42;
    let board_hash = compute_board_hash(board, salt);

    // Claim miss at (0, 0) but it's a hit
    main(board, salt, board_hash, 0, 0, 0);
}
