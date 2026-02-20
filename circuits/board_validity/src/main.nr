// Board Validity Circuit — Phase 1
//
// Proves that a board is a valid Battleship configuration:
// - 5 ships of sizes 5, 4, 3, 3, 2 (17 total cells)
// - Ships placed horizontally or vertically (no diagonal)
// - No overlaps
// - All within 8×8 bounds
// - Poseidon2 hash matches the on-chain commitment
//
// Private inputs: board (64 cells), salt, ship definitions
// Public inputs: board_hash

fn main(
    board: [u8; 64],       // Private: full board (0=water, 1=ship)
    salt: Field,           // Private: commitment salt

    // Ship definitions (private) — each ship: (start_row, start_col, is_horizontal, length)
    ship1: [u32; 4],      // size 5
    ship2: [u32; 4],      // size 4
    ship3: [u32; 4],      // size 3
    ship4: [u32; 4],      // size 3
    ship5: [u32; 4],      // size 2

    board_hash: pub Field, // Public: Poseidon2(board || salt)
) {
    // TODO: Phase 1 implementation
    // 1. Verify ship sizes match [5, 4, 3, 3, 2]
    // 2. Verify each ship is within bounds
    // 3. Mark cells for each ship, verify no overlaps
    // 4. Verify marked cells match board array
    // 5. Verify total cells == 17
    // 6. Verify Poseidon2(board, salt) == board_hash
}
