#![cfg(test)]

use super::*;
use soroban_sdk::{
    contract, contractimpl, testutils::Address as _, Address, Bytes, BytesN, Env,
};

// ============================================================================
// Mock GameHub
// ============================================================================

#[contract]
pub struct MockGameHub;

#[contractimpl]
impl MockGameHub {
    pub fn start_game(
        _env: Env,
        _game_id: Address,
        _session_id: u32,
        _player1: Address,
        _player2: Address,
        _player1_points: i128,
        _player2_points: i128,
    ) {
        // Mock: does nothing
    }

    pub fn end_game(_env: Env, _session_id: u32, _player1_won: bool) {
        // Mock: does nothing
    }

    pub fn add_game(_env: Env, _game_address: Address) {
        // Mock: does nothing
    }
}

// ============================================================================
// Mock Verifier -- always succeeds
// ============================================================================

#[contract]
pub struct MockVerifier;

#[contractimpl]
impl MockVerifier {
    pub fn verify_proof(_env: Env, _public_inputs: Bytes, _proof_bytes: Bytes) {
        // Mock: always succeeds (does nothing)
    }
}

// ============================================================================
// Test Setup Helper
// ============================================================================

struct TestEnvSetup {
    env: Env,
    admin: Address,
    player1: Address,
    player2: Address,
    #[allow(dead_code)]
    contract_id: Address,
    client: PhantomFleetContractClient<'static>,
}

fn setup() -> TestEnvSetup {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let player1 = Address::generate(&env);
    let player2 = Address::generate(&env);

    // Register mocks
    let game_hub_id = env.register(MockGameHub, ());
    let verifier_board_id = env.register(MockVerifier, ());
    let verifier_shot_id = env.register(MockVerifier, ());
    let verifier_sonar_id = env.register(MockVerifier, ());

    // Register game contract
    let contract_id = env.register(
        PhantomFleetContract,
        (
            &admin,
            &game_hub_id,
            &verifier_board_id,
            &verifier_shot_id,
            &verifier_sonar_id,
        ),
    );

    let client = PhantomFleetContractClient::new(&env, &contract_id);

    TestEnvSetup {
        env,
        admin,
        player1,
        player2,
        contract_id,
        client,
    }
}

/// Helper: build respond_shot public inputs: board_hash(32) || x(32) || y(32) || result(32)
fn shot_public_inputs(env: &Env, board_hash: &BytesN<32>, x: u32, y: u32, result: u32) -> Bytes {
    let mut buf = [0u8; 128];
    // board_hash (first 32 bytes)
    let hash_bytes: [u8; 32] = board_hash.to_array();
    buf[..32].copy_from_slice(&hash_bytes);
    // x (32 bytes, big-endian, last byte is value)
    buf[63] = x as u8;
    // y (32 bytes, big-endian, last byte is value)
    buf[95] = y as u8;
    // result (32 bytes, big-endian, last byte is value)
    buf[127] = result as u8;
    Bytes::from_slice(env, &buf)
}

/// Helper: build respond_sonar public inputs: board_hash(32) || x1(32) || y1(32) || x2(32) || y2(32) || count(32)
fn sonar_public_inputs(env: &Env, board_hash: &BytesN<32>, x1: u32, y1: u32, x2: u32, y2: u32, count: u32) -> Bytes {
    let mut buf = [0u8; 192];
    let hash_bytes: [u8; 32] = board_hash.to_array();
    buf[..32].copy_from_slice(&hash_bytes);
    buf[63] = x1 as u8;
    buf[95] = y1 as u8;
    buf[127] = x2 as u8;
    buf[159] = y2 as u8;
    buf[191] = count as u8;
    Bytes::from_slice(env, &buf)
}

/// Helper: dummy board hash
fn dummy_hash(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[1u8; 32])
}

fn dummy_hash2(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[2u8; 32])
}

/// Helper: start a game and commit both boards
fn start_and_commit(setup: &TestEnvSetup) {
    let env = &setup.env;
    let client = &setup.client;

    // Start game
    client.start_game(
        &1u32,
        &setup.player1,
        &setup.player2,
        &100_i128,
        &100_i128,
    );

    // Both players commit boards
    client.commit_board(
        &1u32,
        &setup.player1,
        &dummy_hash(env),
    );
    client.commit_board(
        &1u32,
        &setup.player2,
        &dummy_hash2(env),
    );
}

// ============================================================================
// Tests: Game Start
// ============================================================================

#[test]
fn test_start_game() {
    let s = setup();
    s.client.start_game(
        &1u32,
        &s.player1,
        &s.player2,
        &100_i128,
        &100_i128,
    );

    let game = s.client.get_game(&1u32);
    assert_eq!(game.player1, s.player1);
    assert_eq!(game.player2, s.player2);
    assert_eq!(game.status, GameStatus::Setup);
    assert_eq!(game.player1_committed, false);
    assert_eq!(game.player2_committed, false);
    assert_eq!(game.player1_hits_taken, 0);
    assert_eq!(game.player2_hits_taken, 0);
    assert_eq!(game.current_turn, s.player1);
}

#[test]
#[should_panic(expected = "Error(Contract, #8)")]
fn test_self_play_rejected() {
    let s = setup();
    s.client.start_game(
        &1u32,
        &s.player1,
        &s.player1, // same player
        &100_i128,
        &100_i128,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn test_get_nonexistent_game() {
    let s = setup();
    s.client.get_game(&999u32);
}

// ============================================================================
// Tests: Board Commitment
// ============================================================================

#[test]
fn test_commit_boards() {
    let s = setup();
    let env = &s.env;

    s.client.start_game(
        &1u32,
        &s.player1,
        &s.player2,
        &100_i128,
        &100_i128,
    );

    // Player 1 commits -- still in Setup
    s.client.commit_board(
        &1u32,
        &s.player1,
        &dummy_hash(env),
    );
    let game = s.client.get_game(&1u32);
    assert_eq!(game.player1_committed, true);
    assert_eq!(game.player2_committed, false);
    assert_eq!(game.status, GameStatus::Setup);

    // Player 2 commits -- transitions to Active
    s.client.commit_board(
        &1u32,
        &s.player2,
        &dummy_hash2(env),
    );
    let game = s.client.get_game(&1u32);
    assert_eq!(game.player2_committed, true);
    assert_eq!(game.status, GameStatus::Active);
}

#[test]
#[should_panic(expected = "Error(Contract, #5)")]
fn test_double_commit_rejected() {
    let s = setup();
    let env = &s.env;

    s.client.start_game(
        &1u32,
        &s.player1,
        &s.player2,
        &100_i128,
        &100_i128,
    );

    s.client.commit_board(
        &1u32,
        &s.player1,
        &dummy_hash(env),
    );
    // Try to commit again
    s.client.commit_board(
        &1u32,
        &s.player1,
        &dummy_hash(env),
    );
}

// Board proof verification is now client-side; no on-chain rejection test needed.

// ============================================================================
// Tests: Fire Shot
// ============================================================================

#[test]
fn test_fire_shot() {
    let s = setup();
    start_and_commit(&s);

    // Player1's turn to fire
    s.client.fire_shot(&1u32, &s.player1, &3, &4);

    let game = s.client.get_game(&1u32);
    assert!(game.has_pending_shot);
    // Verify shot details are correct by checking game state
    assert_eq!(game.current_turn, s.player1); // turn hasn't changed yet
}

#[test]
#[should_panic(expected = "Error(Contract, #3)")]
fn test_wrong_turn_fire_rejected() {
    let s = setup();
    start_and_commit(&s);

    // Player2 tries to fire on Player1's turn
    s.client.fire_shot(&1u32, &s.player2, &0, &0);
}

#[test]
#[should_panic(expected = "Error(Contract, #11)")]
fn test_out_of_bounds_shot_rejected() {
    let s = setup();
    start_and_commit(&s);

    s.client.fire_shot(&1u32, &s.player1, &8, &0);
}

#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_double_fire_rejected() {
    let s = setup();
    start_and_commit(&s);

    s.client.fire_shot(&1u32, &s.player1, &0, &0);
    // Try to fire again while pending
    s.client.fire_shot(&1u32, &s.player1, &1, &1);
}

// ============================================================================
// Tests: Respond Shot
// ============================================================================

#[test]
fn test_respond_shot_miss() {
    let s = setup();
    let env = &s.env;
    start_and_commit(&s);

    s.client.fire_shot(&1u32, &s.player1, &3, &4);

    // Player2 responds with miss (defender is p2, hash is dummy_hash2)
    let result = s.client.respond_shot(
        &1u32,
        &s.player2,
        &0u32,
        &shot_public_inputs(env, &dummy_hash2(env), 3, 4, 0),
    );
    assert_eq!(result, 0);

    let game = s.client.get_game(&1u32);
    assert!(!game.has_pending_shot);
    assert_eq!(game.player2_hits_taken, 0); // miss, no hits
    assert_eq!(game.current_turn, s.player2); // turn passes to defender
}

#[test]
fn test_respond_shot_hit() {
    let s = setup();
    let env = &s.env;
    start_and_commit(&s);

    s.client.fire_shot(&1u32, &s.player1, &0, &0);

    // Player2 responds with hit (defender is p2, hash is dummy_hash2)
    let result = s.client.respond_shot(
        &1u32,
        &s.player2,
        &1u32,
        &shot_public_inputs(env, &dummy_hash2(env), 0, 0, 1),
    );
    assert_eq!(result, 1);

    let game = s.client.get_game(&1u32);
    assert_eq!(game.player2_hits_taken, 1);
    assert_eq!(game.current_turn, s.player2);
}

#[test]
#[should_panic(expected = "Error(Contract, #15)")]
fn test_attacker_cannot_respond_own_shot() {
    let s = setup();
    let env = &s.env;
    start_and_commit(&s);

    s.client.fire_shot(&1u32, &s.player1, &0, &0);

    // Player1 tries to respond to their own shot
    s.client.respond_shot(
        &1u32,
        &s.player1,
        &0u32,
        &shot_public_inputs(env, &dummy_hash(env), 0, 0, 0),
    );
}

// ============================================================================
// Tests: Sonar Scan
// ============================================================================

#[test]
fn test_sonar_scan_flow() {
    let s = setup();
    let env = &s.env;
    start_and_commit(&s);

    // Player1 requests sonar on region (0,0)-(3,3)
    s.client.request_sonar(&1u32, &s.player1, &0, &0, &3, &3);

    let game = s.client.get_game(&1u32);
    assert!(game.has_pending_sonar);

    // Player2 responds with count=5 (defender is p2, hash is dummy_hash2)
    let count = s.client.respond_sonar(
        &1u32,
        &s.player2,
        &5u32,
        &sonar_public_inputs(env, &dummy_hash2(env), 0, 0, 3, 3, 5),
    );
    assert_eq!(count, 5);

    let game = s.client.get_game(&1u32);
    assert!(!game.has_pending_sonar);
    assert_eq!(game.sonar_count, 1);
    assert_eq!(game.last_sonar_result, Some(5));
    assert_eq!(game.current_turn, s.player2);
}

#[test]
#[should_panic(expected = "Error(Contract, #12)")]
fn test_invalid_sonar_region_rejected() {
    let s = setup();
    start_and_commit(&s);

    // x1 > x2 invalid
    s.client.request_sonar(&1u32, &s.player1, &5, &0, &3, &3);
}

#[test]
#[should_panic(expected = "Error(Contract, #12)")]
fn test_sonar_out_of_bounds_rejected() {
    let s = setup();
    start_and_commit(&s);

    // x2 >= 8 invalid
    s.client.request_sonar(&1u32, &s.player1, &0, &0, &8, &3);
}

// ============================================================================
// Tests: Win Condition
// ============================================================================

#[test]
fn test_win_condition_17_hits() {
    let s = setup();
    let env = &s.env;
    start_and_commit(&s);

    // Simulate 17 shots all hitting player2
    // Each round: p1 fires, p2 responds hit, turn passes to p2
    // Then p2 fires, p1 responds miss, turn passes to p1
    for i in 0u32..17u32 {
        let x = i % 8;
        let y = i / 8;

        // Player1 fires at player2
        s.client.fire_shot(&1u32, &s.player1, &x, &y);

        if i < 16 {
            // Not the last hit -- respond and continue
            // Defender is player2, so use dummy_hash2
            s.client.respond_shot(
                &1u32,
                &s.player2,
                &1u32,
                &shot_public_inputs(env, &dummy_hash2(env), x, y, 1),
            );

            // Turn is now player2's -- fire back (miss against p1)
            let p2_x = (i + 1) % 8;
            let p2_y = (i + 1) / 8;
            s.client.fire_shot(&1u32, &s.player2, &p2_x, &p2_y);

            // Player1 responds miss -- defender is player1, so use dummy_hash
            s.client.respond_shot(
                &1u32,
                &s.player1,
                &0u32,
                &shot_public_inputs(env, &dummy_hash(env), p2_x, p2_y, 0),
            );
            // Turn back to player1
        } else {
            // 17th hit -- game should end
            s.client.respond_shot(
                &1u32,
                &s.player2,
                &1u32,
                &shot_public_inputs(env, &dummy_hash2(env), x, y, 1),
            );
        }
    }

    let game = s.client.get_game(&1u32);
    assert_eq!(game.status, GameStatus::Ended);
    assert_eq!(game.winner, Some(s.player1.clone()));
    assert_eq!(game.player2_hits_taken, 17);
}

// ============================================================================
// Tests: Complete Game Flow
// ============================================================================

#[test]
fn test_full_game_flow_with_sonar() {
    let s = setup();
    let env = &s.env;
    start_and_commit(&s);

    // Turn 1: Player1 uses sonar scan
    s.client.request_sonar(&1u32, &s.player1, &0, &0, &3, &3);
    // Defender is player2, use dummy_hash2
    s.client.respond_sonar(&1u32, &s.player2, &3u32, &sonar_public_inputs(env, &dummy_hash2(env), 0, 0, 3, 3, 3));

    // Turn 2: Player2 fires a shot
    s.client.fire_shot(&1u32, &s.player2, &0, &0);
    // Defender is player1, use dummy_hash
    let result = s.client.respond_shot(
        &1u32,
        &s.player1,
        &0u32,
        &shot_public_inputs(env, &dummy_hash(env), 0, 0, 0),
    );
    assert_eq!(result, 0); // miss

    // Turn 3: Player1 fires a shot
    s.client.fire_shot(&1u32, &s.player1, &2, &2);
    // Defender is player2, use dummy_hash2
    let result = s.client.respond_shot(
        &1u32,
        &s.player2,
        &1u32,
        &shot_public_inputs(env, &dummy_hash2(env), 2, 2, 1),
    );
    assert_eq!(result, 1); // hit

    let game = s.client.get_game(&1u32);
    assert_eq!(game.player2_hits_taken, 1);
    assert_eq!(game.player1_hits_taken, 0);
    assert_eq!(game.shot_count, 2);
    assert_eq!(game.sonar_count, 1);
    assert_eq!(game.status, GameStatus::Active);
}

// ============================================================================
// Tests: Admin Functions
// ============================================================================

#[test]
fn test_get_admin() {
    let s = setup();
    let admin = s.client.get_admin();
    assert_eq!(admin, s.admin);
}

#[test]
fn test_get_hub() {
    let s = setup();
    let _hub = s.client.get_hub();
    // Just verify it doesn't panic
}
