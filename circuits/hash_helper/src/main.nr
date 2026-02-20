// Hash Helper Circuit
//
// Computes Poseidon2(board || salt) for use as a board commitment hash.
// This is used in the browser to compute hashes matching the game circuits.
//
// Input: board (64 Field elements, 0 or 1), salt (Field)
// Output: Poseidon2 hash (Field)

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
        self.cache = [0; 3];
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

    fn hash(input: [Field; 65], length: u32) -> Field {
        let iv: Field = (length as Field) * 18446744073709551616;
        let mut sponge = Poseidon2Sponge::new(iv);
        for i in 0..input.len() {
            sponge.absorb(input[i]);
        }
        if length != 65 {
            sponge.absorb(1);
        }
        sponge.squeeze()
    }
}

fn main(board: [Field; 64], salt: Field) -> pub Field {
    let mut preimage: [Field; 65] = [0; 65];
    for i in 0..64 {
        preimage[i] = board[i];
    }
    preimage[64] = salt;
    Poseidon2Sponge::hash(preimage, 65)
}

#[test]
fn test_hash_deterministic() {
    let mut board: [Field; 64] = [0; 64];
    board[0] = 1;
    board[1] = 1;
    board[2] = 1;
    let salt = 42;
    let h1 = main(board, salt);
    let h2 = main(board, salt);
    assert(h1 == h2);
}
