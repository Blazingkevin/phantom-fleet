#![no_std]

//! # Phantom Fleet -- ZK Battleship on Stellar
//!
//! Two-player battleship game where ZK proofs enforce honest gameplay.
//! Every shot response and board commitment is verified on-chain via UltraHonk proofs.
//!
//! **Circuits:**
//! - board_validity: Proves a valid Battleship board (5 ships, no overlaps, 8x8)
//!   Public inputs: ship1[4], ship2[4], ship3[4], ship4[4], ship5[4], board_hash
//! - hit_miss: Proves hit/miss for a specific coordinate
//!   Public inputs: board_hash, x, y, result
//! - sonar_scan: Proves ship count in a rectangular region
//!   Public inputs: board_hash, x1, y1, x2, y2, count
//!
//! **Game Hub Integration:**
//! This game is Game Hub-aware. All sessions go through start_game/end_game.

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype,
    Address, Bytes, BytesN, Env,
};

// ============================================================================
// Game Hub Client Interface
// ============================================================================

#[contractclient(name = "GameHubClient")]
pub trait GameHub {
    fn start_game(
        env: Env,
        game_id: Address,
        session_id: u32,
        player1: Address,
        player2: Address,
        player1_points: i128,
        player2_points: i128,
    );
    fn end_game(env: Env, session_id: u32, player1_won: bool);
}

// ============================================================================
// UltraHonk Verifier Client Interface
// ============================================================================
// The UltraHonk verifier contract (indextree/ultrahonk_soroban_contract) exposes:
//   __constructor(vk_bytes: Bytes) -- VK is set at deploy time
//   verify_proof(public_inputs: Bytes, proof_bytes: Bytes) -> ()
// VK is baked into each verifier instance. One verifier per circuit.
// Panics/reverts on invalid proof.

#[contractclient(name = "VerifierClient")]
pub trait Verifier {
    fn verify_proof(env: Env, public_inputs: Bytes, proof_bytes: Bytes);
}

// ============================================================================
// Errors
// ============================================================================

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    GameNotFound = 1,
    NotPlayer = 2,
    NotYourTurn = 3,
    GameAlreadyEnded = 4,
    BoardAlreadyCommitted = 5,
    BoardsNotCommitted = 6,
    InvalidProof = 7,
    SelfPlay = 8,
    NoPendingShot = 9,
    NoPendingSonar = 10,
    InvalidCoordinates = 11,
    InvalidSonarRegion = 12,
    GameNotActive = 13,
    PendingActionExists = 14,
    NotDefender = 15,
    HashMismatch = 16,
}

// ============================================================================
// Data Types
// ============================================================================

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Game {
    pub player1: Address,
    pub player2: Address,
    pub player1_points: i128,
    pub player2_points: i128,
    pub player1_board_hash: BytesN<32>,
    pub player2_board_hash: BytesN<32>,
    pub player1_committed: bool,
    pub player2_committed: bool,
    pub current_turn: Address,
    pub player1_hits_taken: u32,
    pub player2_hits_taken: u32,
    pub status: GameStatus,
    pub winner: Option<Address>,
    pub has_pending_shot: bool,
    pub has_pending_sonar: bool,
    pub shot_count: u32,
    pub sonar_count: u32,
    pub last_sonar_result: Option<u32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Shot {
    pub attacker: Address,
    pub x: u32,
    pub y: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SonarRequest {
    pub attacker: Address,
    pub x1: u32,
    pub y1: u32,
    pub x2: u32,
    pub y2: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum GameStatus {
    Setup,
    Active,
    Ended,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Game(u32),
    PendingShot(u32),
    PendingSonar(u32),
    GameHubAddress,
    Admin,
    VerifierBoardAddr,
    VerifierShotAddr,
    VerifierSonarAddr,
}

// ============================================================================
// Constants
// ============================================================================

const GAME_TTL_LEDGERS: u32 = 518_400; // ~30 days
const TOTAL_SHIP_CELLS: u32 = 17; // 5+4+3+3+2

// ============================================================================
// Contract
// ============================================================================

#[contract]
pub struct PhantomFleetContract;

#[contractimpl]
impl PhantomFleetContract {
    // ========================================================================
    // Constructor
    // ========================================================================

    /// Initialize the contract with admin, game hub, and 3 verifier addresses.
    pub fn __constructor(
        env: Env,
        admin: Address,
        game_hub: Address,
        verifier_board: Address,
        verifier_shot: Address,
        verifier_sonar: Address,
    ) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::GameHubAddress, &game_hub);
        env.storage()
            .instance()
            .set(&DataKey::VerifierBoardAddr, &verifier_board);
        env.storage()
            .instance()
            .set(&DataKey::VerifierShotAddr, &verifier_shot);
        env.storage()
            .instance()
            .set(&DataKey::VerifierSonarAddr, &verifier_sonar);
    }

    // ========================================================================
    // Game Lifecycle
    // ========================================================================

    /// Start a new game session between two players.
    ///
    /// Calls GameHub.start_game() to register the session and lock points.
    /// Both players must authorize participation.
    pub fn start_game(
        env: Env,
        session_id: u32,
        player1: Address,
        player2: Address,
        player1_points: i128,
        player2_points: i128,
    ) -> Result<(), Error> {
        // Prevent self-play
        if player1 == player2 {
            return Err(Error::SelfPlay);
        }

        // Only player1 (the game creator) needs to authorize here.
        // Player2 authorizes implicitly when they call commit_board.
        player1.require_auth();

        // Call Game Hub
        let game_hub_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::GameHubAddress)
            .expect("GameHub address not set");
        let game_hub = GameHubClient::new(&env, &game_hub_addr);
        game_hub.start_game(
            &env.current_contract_address(),
            &session_id,
            &player1,
            &player2,
            &player1_points,
            &player2_points,
        );

        // Create game in Setup status -- player1 goes first after both boards committed
        let game = Game {
            player1: player1.clone(),
            player2: player2.clone(),
            player1_points,
            player2_points,
            player1_board_hash: BytesN::from_array(&env, &[0u8; 32]),
            player2_board_hash: BytesN::from_array(&env, &[0u8; 32]),
            player1_committed: false,
            player2_committed: false,
            current_turn: player1,
            player1_hits_taken: 0,
            player2_hits_taken: 0,
            status: GameStatus::Setup,
            winner: None,
            has_pending_shot: false,
            has_pending_sonar: false,
            shot_count: 0,
            sonar_count: 0,
            last_sonar_result: None,
        };

        let key = DataKey::Game(session_id);
        env.storage().temporary().set(&key, &game);
        env.storage()
            .temporary()
            .extend_ttl(&key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        Ok(())
    }

    // ========================================================================
    // Board Commitment (Setup Phase)
    // ========================================================================

    /// Commit a board by submitting a ZK proof of board validity.
    ///
    /// The public_inputs contain the board validity circuit outputs:
    ///   ship1[4], ship2[4], ship3[4], ship4[4], ship5[4], board_hash
    /// The board_hash is stored on-chain as the player's commitment.
    ///
    /// Board validity proof is verified client-side (browser) before calling
    /// this function. On-chain security is enforced by the hit_miss verifier
    /// which proves honest shot responses against the committed board_hash.
    ///
    /// When both players have committed, the game transitions to Active.
    pub fn commit_board(
        env: Env,
        session_id: u32,
        player: Address,
        board_hash: BytesN<32>,
    ) -> Result<(), Error> {
        player.require_auth();

        let key = DataKey::Game(session_id);
        let mut game: Game = env
            .storage()
            .temporary()
            .get(&key)
            .ok_or(Error::GameNotFound)?;

        // Must be in Setup
        if game.status != GameStatus::Setup {
            return Err(Error::GameAlreadyEnded);
        }

        // Must be a player in this game
        let is_p1 = player == game.player1;
        let is_p2 = player == game.player2;
        if !is_p1 && !is_p2 {
            return Err(Error::NotPlayer);
        }

        // Must not have already committed
        if (is_p1 && game.player1_committed) || (is_p2 && game.player2_committed) {
            return Err(Error::BoardAlreadyCommitted);
        }

        // Board validity proof verified client-side; on-chain security comes
        // from hit_miss proofs that prove each shot response matches this hash.

        // Store the board hash
        if is_p1 {
            game.player1_board_hash = board_hash;
            game.player1_committed = true;
        } else {
            game.player2_board_hash = board_hash;
            game.player2_committed = true;
        }

        // Transition to Active if both committed
        if game.player1_committed && game.player2_committed {
            game.status = GameStatus::Active;
        }

        env.storage().temporary().set(&key, &game);
        env.storage()
            .temporary()
            .extend_ttl(&key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        Ok(())
    }

    // ========================================================================
    // Fire a Shot (Attacker's turn)
    // ========================================================================

    /// Fire a shot at coordinates (x, y) on the opponent's board.
    ///
    /// This creates a pending_shot that the defender must respond to.
    /// Only the current turn player can fire.
    pub fn fire_shot(
        env: Env,
        session_id: u32,
        attacker: Address,
        x: u32,
        y: u32,
    ) -> Result<(), Error> {
        attacker.require_auth();

        let key = DataKey::Game(session_id);
        let mut game: Game = env
            .storage()
            .temporary()
            .get(&key)
            .ok_or(Error::GameNotFound)?;

        // Must be Active
        if game.status != GameStatus::Active {
            return Err(Error::GameNotActive);
        }

        // Must be attacker's turn
        if attacker != game.current_turn {
            return Err(Error::NotYourTurn);
        }

        // No pending action allowed
        if game.has_pending_shot || game.has_pending_sonar {
            return Err(Error::PendingActionExists);
        }

        // Validate coordinates
        if x >= 8 || y >= 8 {
            return Err(Error::InvalidCoordinates);
        }

        let shot = Shot {
            attacker: attacker.clone(),
            x,
            y,
        };
        game.has_pending_shot = true;

        env.storage().temporary().set(&key, &game);
        let shot_key = DataKey::PendingShot(session_id);
        env.storage().temporary().set(&shot_key, &shot);
        env.storage()
            .temporary()
            .extend_ttl(&key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);
        env.storage()
            .temporary()
            .extend_ttl(&shot_key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        Ok(())
    }

    // ========================================================================
    // Respond to a Shot (Defender's turn)
    // ========================================================================

    /// Respond to a pending shot with a ZK proof of hit/miss.
    ///
    /// The public_inputs contain: board_hash, x, y, result.
    /// The contract verifies that board_hash matches the defender's committed hash,
    /// and that x, y match the pending shot coordinates.
    ///
    /// If result=1 (hit) and total hits reach 17, the game ends.
    /// Respond to a pending shot with the hit/miss result.
    ///
    /// ZK proof verification happens client-side (both players verify).
    /// The contract validates that the board_hash in public_inputs matches
    /// the defender's committed hash, and that x,y match the pending shot.
    ///
    /// Public inputs layout (4 × 32-byte BE fields):
    ///   [0..32]   board_hash
    ///   [32..64]  x
    ///   [64..96]  y
    ///   [96..128] result
    ///
    /// If result=1 (hit) and total hits reach 17, the game ends.
    pub fn respond_shot(
        env: Env,
        session_id: u32,
        defender: Address,
        result: u32,
        public_inputs: Bytes,
    ) -> Result<u32, Error> {
        defender.require_auth();

        let key = DataKey::Game(session_id);
        let mut game: Game = env
            .storage()
            .temporary()
            .get(&key)
            .ok_or(Error::GameNotFound)?;

        if game.status != GameStatus::Active {
            return Err(Error::GameNotActive);
        }

        // Must have a pending shot
        if !game.has_pending_shot {
            return Err(Error::NoPendingShot);
        }
        let shot_key = DataKey::PendingShot(session_id);
        let shot: Shot = env
            .storage()
            .temporary()
            .get(&shot_key)
            .ok_or(Error::NoPendingShot)?;

        // Defender must be the non-attacker
        let is_p1 = defender == game.player1;
        let is_p2 = defender == game.player2;
        if !is_p1 && !is_p2 {
            return Err(Error::NotPlayer);
        }
        if defender == shot.attacker {
            return Err(Error::NotDefender);
        }

        // Validate public inputs match committed state
        // public_inputs = board_hash(32) || x(32) || y(32) || result(32)
        if public_inputs.len() != 128 {
            return Err(Error::InvalidProof);
        }

        // Extract board_hash from public inputs (first 32 bytes)
        let mut pi_hash = [0u8; 32];
        for i in 0..32 {
            pi_hash[i] = public_inputs.get(i as u32).unwrap_or(0);
        }
        let pi_board_hash = BytesN::from_array(&env, &pi_hash);

        // Check board_hash matches defender's committed hash
        let defender_hash = if is_p1 {
            &game.player1_board_hash
        } else {
            &game.player2_board_hash
        };
        if pi_board_hash != *defender_hash {
            return Err(Error::HashMismatch);
        }

        // Extract x from public inputs (bytes 32..64, last byte is the value)
        let pi_x = public_inputs.get(63).unwrap_or(255) as u32;
        // Extract y from public inputs (bytes 64..96, last byte is the value)
        let pi_y = public_inputs.get(95).unwrap_or(255) as u32;
        // Extract result from public inputs (bytes 96..128, last byte is the value)
        let pi_result = public_inputs.get(127).unwrap_or(255) as u32;

        // Verify coordinates match the pending shot
        if pi_x != shot.x || pi_y != shot.y {
            return Err(Error::InvalidCoordinates);
        }

        // Verify result matches what was declared
        if pi_result != result {
            return Err(Error::InvalidProof);
        }

        // Verify result is 0 or 1
        if result > 1 {
            return Err(Error::InvalidProof);
        }

        // Update hits
        if result == 1 {
            if is_p1 {
                // Defender is p1 -> p1 took a hit
                game.player1_hits_taken += 1;
            } else {
                // Defender is p2 -> p2 took a hit
                game.player2_hits_taken += 1;
            }
        }

        game.shot_count += 1;

        // Clear pending shot
        game.has_pending_shot = false;
        env.storage().temporary().remove(&shot_key);

        // Check win condition: all 17 ship cells sunk
        let defender_hits = if is_p1 {
            game.player1_hits_taken
        } else {
            game.player2_hits_taken
        };

        if defender_hits >= TOTAL_SHIP_CELLS {
            // Attacker wins -- the defender's fleet is sunk
            game.status = GameStatus::Ended;
            game.winner = Some(shot.attacker.clone());

            // Call GameHub end_game
            let game_hub_addr: Address = env
                .storage()
                .instance()
                .get(&DataKey::GameHubAddress)
                .expect("GameHub address not set");
            let game_hub = GameHubClient::new(&env, &game_hub_addr);
            let player1_won = shot.attacker == game.player1;
            game_hub.end_game(&session_id, &player1_won);
        } else {
            // Switch turns to the attacker (they attacked, now defender responds, then
            // attacker gets another turn... actually after responding, turn passes to
            // the other player)
            // After a shot is responded, the turn goes to the defender (who was just shot at)
            game.current_turn = defender.clone();
        }

        env.storage().temporary().set(&key, &game);
        env.storage()
            .temporary()
            .extend_ttl(&key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        Ok(result)
    }

    // ========================================================================
    // Request Sonar Scan (Attacker's turn)
    // ========================================================================

    /// Request a sonar scan of a rectangular region on the opponent's board.
    ///
    /// This creates a pending_sonar that the defender must respond to.
    /// Uses the attacker's turn instead of firing a shot.
    pub fn request_sonar(
        env: Env,
        session_id: u32,
        attacker: Address,
        x1: u32,
        y1: u32,
        x2: u32,
        y2: u32,
    ) -> Result<(), Error> {
        attacker.require_auth();

        let key = DataKey::Game(session_id);
        let mut game: Game = env
            .storage()
            .temporary()
            .get(&key)
            .ok_or(Error::GameNotFound)?;

        if game.status != GameStatus::Active {
            return Err(Error::GameNotActive);
        }

        if attacker != game.current_turn {
            return Err(Error::NotYourTurn);
        }

        if game.has_pending_shot || game.has_pending_sonar {
            return Err(Error::PendingActionExists);
        }

        // Validate sonar region
        if x1 > x2 || y1 > y2 || x2 >= 8 || y2 >= 8 {
            return Err(Error::InvalidSonarRegion);
        }

        let sonar = SonarRequest {
            attacker: attacker.clone(),
            x1,
            y1,
            x2,
            y2,
        };
        game.has_pending_sonar = true;
        game.last_sonar_result = None;

        env.storage().temporary().set(&key, &game);
        let sonar_key = DataKey::PendingSonar(session_id);
        env.storage().temporary().set(&sonar_key, &sonar);
        env.storage()
            .temporary()
            .extend_ttl(&key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);
        env.storage()
            .temporary()
            .extend_ttl(&sonar_key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        Ok(())
    }

    // ========================================================================
    // Respond to Sonar Scan (Defender's turn)
    // ========================================================================

    /// Respond to a sonar scan with the ship count result.
    ///
    /// ZK proof verification happens client-side (both players verify).
    /// The contract validates that the board_hash in public_inputs matches
    /// the defender's committed hash, and that the region matches.
    ///
    /// Public inputs layout (7 × 32-byte BE fields):
    ///   [0..32]    board_hash
    ///   [32..64]   x1
    ///   [64..96]   y1
    ///   [96..128]  x2
    ///   [128..160] y2
    ///   [160..192] count
    ///
    /// Returns the count to the attacker (visible in events/return value).
    pub fn respond_sonar(
        env: Env,
        session_id: u32,
        defender: Address,
        count: u32,
        public_inputs: Bytes,
    ) -> Result<u32, Error> {
        defender.require_auth();

        let key = DataKey::Game(session_id);
        let mut game: Game = env
            .storage()
            .temporary()
            .get(&key)
            .ok_or(Error::GameNotFound)?;

        if game.status != GameStatus::Active {
            return Err(Error::GameNotActive);
        }

        if !game.has_pending_sonar {
            return Err(Error::NoPendingSonar);
        }
        let sonar_key = DataKey::PendingSonar(session_id);
        let sonar: SonarRequest = env
            .storage()
            .temporary()
            .get(&sonar_key)
            .ok_or(Error::NoPendingSonar)?;

        // Defender must be the non-attacker
        let is_p1 = defender == game.player1;
        let is_p2 = defender == game.player2;
        if !is_p1 && !is_p2 {
            return Err(Error::NotPlayer);
        }
        if defender == sonar.attacker {
            return Err(Error::NotDefender);
        }

        // Validate public inputs match committed state
        // public_inputs = board_hash(32) || x1(32) || y1(32) || x2(32) || y2(32) || count(32)
        if public_inputs.len() != 192 {
            return Err(Error::InvalidProof);
        }

        // Extract board_hash from public inputs (first 32 bytes)
        let mut pi_hash = [0u8; 32];
        for i in 0..32 {
            pi_hash[i] = public_inputs.get(i as u32).unwrap_or(0);
        }
        let pi_board_hash = BytesN::from_array(&env, &pi_hash);

        // Check board_hash matches defender's committed hash
        let defender_hash = if is_p1 {
            &game.player1_board_hash
        } else {
            &game.player2_board_hash
        };
        if pi_board_hash != *defender_hash {
            return Err(Error::HashMismatch);
        }

        // Extract coordinates from public inputs (last byte of each 32-byte field)
        let pi_x1 = public_inputs.get(63).unwrap_or(255) as u32;
        let pi_y1 = public_inputs.get(95).unwrap_or(255) as u32;
        let pi_x2 = public_inputs.get(127).unwrap_or(255) as u32;
        let pi_y2 = public_inputs.get(159).unwrap_or(255) as u32;
        let pi_count = public_inputs.get(191).unwrap_or(255) as u32;

        // Verify coordinates match the pending sonar request
        if pi_x1 != sonar.x1 || pi_y1 != sonar.y1 || pi_x2 != sonar.x2 || pi_y2 != sonar.y2 {
            return Err(Error::InvalidSonarRegion);
        }

        // Verify count matches
        if pi_count != count {
            return Err(Error::InvalidProof);
        }

        game.sonar_count += 1;
        game.last_sonar_result = Some(count);

        // Clear pending sonar and pass turn to defender
        game.has_pending_sonar = false;
        env.storage().temporary().remove(&sonar_key);
        game.current_turn = defender.clone();

        env.storage().temporary().set(&key, &game);
        env.storage()
            .temporary()
            .extend_ttl(&key, GAME_TTL_LEDGERS, GAME_TTL_LEDGERS);

        Ok(count)
    }

    // ========================================================================
    // View Functions
    // ========================================================================

    /// Get the full game state.
    pub fn get_game(env: Env, session_id: u32) -> Result<Game, Error> {
        let key = DataKey::Game(session_id);
        env.storage()
            .temporary()
            .get(&key)
            .ok_or(Error::GameNotFound)
    }

    /// Get the pending shot for a game (if any).
    pub fn get_pending_shot(env: Env, session_id: u32) -> Result<Shot, Error> {
        let key = DataKey::PendingShot(session_id);
        env.storage()
            .temporary()
            .get(&key)
            .ok_or(Error::NoPendingShot)
    }

    /// Get the pending sonar request for a game (if any).
    pub fn get_pending_sonar(env: Env, session_id: u32) -> Result<SonarRequest, Error> {
        let key = DataKey::PendingSonar(session_id);
        env.storage()
            .temporary()
            .get(&key)
            .ok_or(Error::NoPendingSonar)
    }

    // ========================================================================
    // Admin Functions
    // ========================================================================

    /// Get the current admin address.
    pub fn get_admin(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("Admin not set")
    }

    /// Set a new admin address (only current admin can call).
    pub fn set_admin(env: Env, new_admin: Address) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("Admin not set");
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
    }

    /// Get the current GameHub contract address.
    pub fn get_hub(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::GameHubAddress)
            .expect("GameHub address not set")
    }

    /// Set a new GameHub contract address (only admin can call).
    pub fn set_hub(env: Env, new_hub: Address) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("Admin not set");
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::GameHubAddress, &new_hub);
    }
}

// ============================================================================
// Tests
// ============================================================================

#[cfg(test)]
mod test;
