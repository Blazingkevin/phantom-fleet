#![no_std]

//! # Phantom Fleet — ZK Battleship on Stellar
//!
//! Two-player battleship game where ZK proofs enforce honest gameplay.
//! Every shot response and board commitment is verified on-chain via UltraHonk proofs.
//!
//! **Game Hub Integration:**
//! This game is Game Hub-aware. All sessions go through start_game/end_game.

use soroban_sdk::{
    contract, contractimpl, contracttype, contracterror, contractclient,
    Address, BytesN, Bytes, Env, Vec, IntoVal, vec,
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
// Verifier Client Interface
// ============================================================================

#[contractclient(name = "VerifierClient")]
pub trait Verifier {
    fn verify_proof(env: Env, public_inputs: Vec<Bytes>, proof_bytes: Bytes) -> bool;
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
    AlreadyShotHere = 12,
    InvalidSonarRegion = 13,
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
    pub pending_shot: Option<Shot>,
    pub pending_sonar: Option<SonarRequest>,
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
    GameHubAddress,
    Admin,
    VerifierBoardAddr,
    VerifierShotAddr,
    VerifierSonarAddr,
}

// ============================================================================
// TTL
// ============================================================================

const GAME_TTL_LEDGERS: u32 = 518_400; // 30 days

// ============================================================================
// Contract
// ============================================================================

#[contract]
pub struct PhantomFleetContract;

#[contractimpl]
impl PhantomFleetContract {
    /// Initialize the contract.
    pub fn __constructor(
        env: Env,
        admin: Address,
        game_hub: Address,
        verifier_board: Address,
        verifier_shot: Address,
        verifier_sonar: Address,
    ) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::GameHubAddress, &game_hub);
        env.storage().instance().set(&DataKey::VerifierBoardAddr, &verifier_board);
        env.storage().instance().set(&DataKey::VerifierShotAddr, &verifier_shot);
        env.storage().instance().set(&DataKey::VerifierSonarAddr, &verifier_sonar);
    }

    // TODO: Implement in Phase 2
    // - start_game
    // - commit_board
    // - fire_shot
    // - respond_shot
    // - request_sonar
    // - respond_sonar
    // - get_game

    /// Placeholder: get game state
    pub fn get_game(env: Env, session_id: u32) -> Result<Game, Error> {
        let key = DataKey::Game(session_id);
        env.storage()
            .temporary()
            .get(&key)
            .ok_or(Error::GameNotFound)
    }
}

// ============================================================================
// Tests
// ============================================================================

#[cfg(test)]
mod test;
