#![no_std]

//! Mock Game Hub for testnet testing.
//!
//! Accepts start_game / end_game calls without doing anything.
//! Matches the interface expected by Phantom Fleet's GameHubClient.

use soroban_sdk::{contract, contractimpl, Address, Env, log};

#[contract]
pub struct MockGameHubContract;

#[contractimpl]
impl MockGameHubContract {
    /// Register a new game session. In production this locks points/tokens.
    pub fn start_game(
        env: Env,
        game_id: Address,
        session_id: u32,
        player1: Address,
        player2: Address,
        player1_points: i128,
        player2_points: i128,
    ) {
        log!(
            &env,
            "MockGameHub: start_game session={}, p1={}, p2={}, pts=({},{}), game={}",
            session_id,
            player1,
            player2,
            player1_points,
            player2_points,
            game_id
        );
    }

    /// End a game session. In production this distributes rewards.
    pub fn end_game(env: Env, session_id: u32, player1_won: bool) {
        log!(
            &env,
            "MockGameHub: end_game session={}, player1_won={}",
            session_id,
            player1_won
        );
    }
}
