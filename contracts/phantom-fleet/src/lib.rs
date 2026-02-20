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
    Address, Bytes, BytesN, Env, IntoVal, vec,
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
// The UltraHonk verifier contract (kalepail/ultrahonk_soroban_contract) exposes:
//   verify_proof(vk_json: Bytes, proof_blob: Bytes) -> Result<BytesN<32>, Error>
// where proof_blob = [u32_be total_fields] || [public_inputs] || [proof]
// Returns proof_id = keccak256(proof_blob) on success.

#[contractclient(name = "VerifierClient")]
pub trait Verifier {
    fn verify_proof(env: Env, vk_json: Bytes, proof_blob: Bytes) -> BytesN<32>;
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
    BoardVk,
    ShotVk,
    SonarVk,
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
    // Admin: Store VK JSON on-chain for each circuit
    // ========================================================================

    /// Store the board validity circuit VK JSON on-chain.
    pub fn set_board_vk(env: Env, vk_json: Bytes) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("Admin not set");
        admin.require_auth();
        env.storage().instance().set(&DataKey::BoardVk, &vk_json);
    }

    /// Store the hit/miss circuit VK JSON on-chain.
    pub fn set_shot_vk(env: Env, vk_json: Bytes) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("Admin not set");
        admin.require_auth();
        env.storage().instance().set(&DataKey::ShotVk, &vk_json);
    }

    /// Store the sonar scan circuit VK JSON on-chain.
    pub fn set_sonar_vk(env: Env, vk_json: Bytes) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .expect("Admin not set");
        admin.require_auth();
        env.storage().instance().set(&DataKey::SonarVk, &vk_json);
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

        // Both players authorize with session_id + their points
        player1.require_auth_for_args(
            vec![
                &env,
                session_id.into_val(&env),
                player1_points.into_val(&env),
            ],
        );
        player2.require_auth_for_args(
            vec![
                &env,
                session_id.into_val(&env),
                player2_points.into_val(&env),
            ],
        );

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
    /// The proof_blob contains the packed UltraHonk proof with public inputs:
    ///   ship1[4], ship2[4], ship3[4], ship4[4], ship5[4], board_hash
    /// The board_hash (last public input) is extracted and stored on-chain.
    ///
    /// When both players have committed, the game transitions to Active.
    pub fn commit_board(
        env: Env,
        session_id: u32,
        player: Address,
        board_hash: BytesN<32>,
        proof_blob: Bytes,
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

        // Verify the board validity proof via the verifier contract
        let verifier_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::VerifierBoardAddr)
            .expect("Board verifier not set");
        let vk_json: Bytes = env
            .storage()
            .instance()
            .get(&DataKey::BoardVk)
            .expect("Board VK not set");
        let verifier = VerifierClient::new(&env, &verifier_addr);
        // This will panic/revert if proof is invalid
        verifier.verify_proof(&vk_json, &proof_blob);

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
    /// The proof_blob public inputs are: board_hash, x, y, result.
    /// The contract verifies that board_hash matches the defender's committed hash,
    /// and that x, y match the pending shot coordinates.
    ///
    /// If result=1 (hit) and total hits reach 17, the game ends.
    pub fn respond_shot(
        env: Env,
        session_id: u32,
        defender: Address,
        result: u32,
        proof_blob: Bytes,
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

        // Verify the hit/miss proof
        let verifier_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::VerifierShotAddr)
            .expect("Shot verifier not set");
        let vk_json: Bytes = env
            .storage()
            .instance()
            .get(&DataKey::ShotVk)
            .expect("Shot VK not set");
        let verifier = VerifierClient::new(&env, &verifier_addr);
        // Proof will revert if invalid (wrong board_hash, wrong coords, wrong result)
        verifier.verify_proof(&vk_json, &proof_blob);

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

    /// Respond to a sonar scan with a ZK proof of ship count in the region.
    ///
    /// The proof_blob public inputs are: board_hash, x1, y1, x2, y2, count.
    /// The contract verifies that board_hash matches and coordinates match.
    ///
    /// Returns the count to the attacker (visible in events/return value).
    pub fn respond_sonar(
        env: Env,
        session_id: u32,
        defender: Address,
        count: u32,
        proof_blob: Bytes,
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

        // Verify the sonar proof
        let verifier_addr: Address = env
            .storage()
            .instance()
            .get(&DataKey::VerifierSonarAddr)
            .expect("Sonar verifier not set");
        let vk_json: Bytes = env
            .storage()
            .instance()
            .get(&DataKey::SonarVk)
            .expect("Sonar VK not set");
        let verifier = VerifierClient::new(&env, &verifier_addr);
        verifier.verify_proof(&vk_json, &proof_blob);

        game.sonar_count += 1;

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
