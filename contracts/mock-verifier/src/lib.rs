#![no_std]

//! Mock UltraHonk verifier for testnet testing.
//! 
//! Accepts any proof and returns a fake proof_id.
//! Has the same interface as the real verifier so our game contract
//! can call it without changes.

use soroban_sdk::{contract, contractimpl, Bytes, BytesN, Env};

#[contract]
pub struct MockVerifierContract;

#[contractimpl]
impl MockVerifierContract {
    /// Accept any proof and return a deterministic proof_id.
    /// In production this does real UltraHonk verification.
    pub fn verify_proof(_env: Env, _vk_json: Bytes, proof_blob: Bytes) -> BytesN<32> {
        // Return keccak-ish hash of proof_blob length as proof_id
        let len = proof_blob.len() as u8;
        let mut hash = [0u8; 32];
        hash[0] = len;
        hash[1] = 0xAA;
        hash[31] = 0xFF;
        BytesN::from_array(&_env, &hash)
    }
}
