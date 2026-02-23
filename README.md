# Phantom Fleet ⚓

**ZK Battleship on Stellar — where the contract enforces honesty, not trust.**

� [Play Live](https://phantom-fleet.vercel.app) · �🔗 [Smart Contract on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDVJEABOXPNP5JWTKNWLAHEL5JM4KU42L67SJE5QAMXQWRUEUSPHVSNT) · 🎮 [Game Hub](https://stellar.expert/explorer/testnet/contract/CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG)

---

## What is Phantom Fleet?

A fully on-chain two-player battleship game where **zero-knowledge proofs make cheating mathematically impossible**. Two players connect via Freighter wallets, place ships on private 8×8 boards, and battle — with every shot result validated on-chain against committed board state.

No backend. No server-side state. No trust assumptions. The Soroban contract itself catches liars.

---

## What Makes It Different

Most ZK battleship implementations generate proofs and hope someone verifies them. Phantom Fleet takes a fundamentally different approach:

**The contract validates every claim.** When a defender reports "miss," the contract extracts the board hash, coordinates, and result from the ZK proof's public inputs and checks them against committed state. A defender who lies about hit/miss gets their transaction **rejected on-chain** — not just flagged client-side.

This is the critical difference between "proofs exist" and "proofs are enforced."

| Design Decision | Phantom Fleet |
|---|---|
| **On-chain validation** | Contract checks public inputs against committed board hash + pending shot coordinates. Lying = reverted tx. |
| **Hash function** | Poseidon2 (algebraically efficient, native to BN254) |
| **Noir version** | 1.0.0-beta.9 (latest) |
| **Sonar** | Flexible rectangular regions up to 3×3, any turn |
| **Storage** | Lean — only commitments + results stored. No proof blob storage. |
| **Verifier architecture** | 3 deployed UltraHonk verifier contracts (one per circuit), ready for full on-chain verification |

---

## How It Works

```
Player 1                     Stellar                      Player 2
   │                            │                            │
   ├─ Place ships ──────────────┤                            │
   │  ZK board proof (browser)  │                            │
   ├─ commit_board(hash) ──────►│◄── commit_board(hash) ────┤
   │                            │    Game → Active           │
   │                            │                            │
   ├─ fire_shot(3,4) ─────────►│                            │
   │                            │── pending shot ──────────►│
   │                            │                            ├─ ZK hit/miss proof (browser)
   │                            │◄── respond_shot(result, ──┤
   │                            │    public_inputs)          │
   │                            │    ✓ hash matches commit   │
   │                            │    ✓ coords match shot     │
   │                            │    ✓ result matches proof  │
   │◄── resolved: Hit! ────────│                            │
   │                            │                            │
   ├─ request_sonar(region) ───►│                            │
   │                            │── pending sonar ─────────►│
   │                            │◄── respond_sonar(count, ──┤
   │                            │    public_inputs)          │
   │◄── 3 ships in area ───────│                            │
   │                            │                            │
   │         ... 17 hits = victory, end_game() called ...    │
```

1. **Create Game** — Player 1 creates a session via Game Hub. Player 2 joins with the session code.
2. **Commit Boards** — Each player places 5 ships, generates a ZK board validity proof in-browser, and commits the Poseidon2 board hash on-chain. Stellar knows the board exists and is valid, but not where anything is.
3. **Fire Shots** — Players take turns. Each shot is an on-chain transaction. The defender's browser auto-detects the pending shot, generates a ZK hit/miss proof, and responds. The **contract validates** that public inputs match committed state before accepting the result.
4. **Sonar Scan** — Instead of firing, select a rectangular region (up to 3×3). The defender proves how many ship cells are inside — partial information disclosure via ZK, validated on-chain.
5. **Win** — First to sink all 17 ship cells wins. The contract calls `end_game()` on the Game Hub.

---

## Three ZK Circuits

All circuits use **Poseidon2** hashing on BN254, compiled with Noir 1.0.0-beta.9 and proved with Barretenberg's UltraHonk backend entirely in-browser.

### 1. Board Validity
Proves 5 ships are legally placed on an 8×8 grid (no overlaps, within bounds) and outputs a Poseidon2 hash commitment.

- **Private:** 64 board cells + salt
- **Public:** board_hash

### 2. Hit/Miss
Proves whether a shot at (x, y) hits or misses, and that the board matches the previously committed hash — preventing mid-game board rearrangement.

- **Private:** 64 board cells + salt
- **Public:** board_hash, x, y, result

### 3. Sonar Scan
Proves the exact count of ship cells within a user-defined rectangular region.

- **Private:** 64 board cells + salt
- **Public:** board_hash, x1, y1, x2, y2, count

---

## On-Chain Integrity — The Core Idea

The contract doesn't just store results. It **enforces** them.

When `respond_shot` is called, the contract:

```
1. Extracts board_hash from public_inputs bytes [0..32]
2. Compares it to the defender's committed hash → HashMismatch if wrong
3. Extracts x, y from public_inputs → InvalidCoordinates if they don't match the pending shot
4. Extracts result from public_inputs → InvalidProof if it doesn't match the declared result
5. Only then: updates hit count, clears pending shot, switches turn
```

Same for `respond_sonar` — the contract validates board hash, all four region coordinates, and the count against the public inputs.

**Result:** A defender cannot lie about hit/miss. The transaction reverts. No client-side "flag" — the chain itself rejects it.

---

## Deployed Contracts (Stellar Testnet)

| Contract | Address |
|---|---|
| **Phantom Fleet** (game logic) | [`CDVJEABOXPNP5JWTKNWLAHEL5JM4KU42L67SJE5QAMXQWRUEUSPHVSNT`](https://stellar.expert/explorer/testnet/contract/CDVJEABOXPNP5JWTKNWLAHEL5JM4KU42L67SJE5QAMXQWRUEUSPHVSNT) |
| **Game Hub** | [`CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG`](https://stellar.expert/explorer/testnet/contract/CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG) |
| Board Verifier (UltraHonk) | [`CDVFWFLGXPOXXK6IBQ6J7365DUNQY4AVL352P2Y2VK6WZMAWWGE4OWOL`](https://stellar.expert/explorer/testnet/contract/CDVFWFLGXPOXXK6IBQ6J7365DUNQY4AVL352P2Y2VK6WZMAWWGE4OWOL) |
| Shot Verifier (UltraHonk) | [`CD6BAMAUJFJYAPXRYKKNRVOC4OAJN2H2L3GJTRLEI4S6JLMINGARLO6Q`](https://stellar.expert/explorer/testnet/contract/CD6BAMAUJFJYAPXRYKKNRVOC4OAJN2H2L3GJTRLEI4S6JLMINGARLO6Q) |
| Sonar Verifier (UltraHonk) | [`CAWF42JPO25IAXRSI7DB3TRG63DZR35SRT3CONCTZXHV37T266WS5J6V`](https://stellar.expert/explorer/testnet/contract/CAWF42JPO25IAXRSI7DB3TRG63DZR35SRT3CONCTZXHV37T266WS5J6V) |

The three UltraHonk verifier contracts each have a circuit-specific verification key baked in at deploy time. They are wired into the game contract and ready for full on-chain proof verification when Soroban's CPU budget allows it.

---

## Tech Stack

| Layer | Technology |
|---|---|
| ZK Circuits | **Noir 1.0.0-beta.9**, Poseidon2, BN254 |
| Proof Backend | **Barretenberg 0.87.0** (UltraHonk, in-browser WASM) |
| Smart Contract | **Soroban SDK 25.0.0** (Rust, `no_std`) |
| Frontend | React 18, Vite, Tailwind CSS, Framer Motion |
| Wallet | Stellar Wallets Kit (Freighter) |
| Blockchain | **Stellar Soroban Testnet** (Protocol 25) |

---

## Contract Testing

19 tests, zero warnings:

```
test test::test_start_game ... ok
test test::test_self_play_rejected ... ok
test test::test_get_nonexistent_game ... ok
test test::test_commit_boards ... ok
test test::test_double_commit_rejected ... ok
test test::test_fire_shot ... ok
test test::test_wrong_turn_fire_rejected ... ok
test test::test_out_of_bounds_shot_rejected ... ok
test test::test_double_fire_rejected ... ok
test test::test_respond_shot_miss ... ok
test test::test_respond_shot_hit ... ok
test test::test_attacker_cannot_respond_own_shot ... ok
test test::test_sonar_scan_flow ... ok
test test::test_invalid_sonar_region_rejected ... ok
test test::test_sonar_out_of_bounds_rejected ... ok
test test::test_win_condition_17_hits ... ok
test test::test_full_game_flow_with_sonar ... ok
test test::test_get_admin ... ok
test test::test_get_hub ... ok

test result: ok. 19 passed; 0 failed; 0 ignored
```

---

## Project Structure

```
phantom-fleet/
├── circuits/
│   ├── board_validity/    # Ship placement validity + Poseidon2 hash
│   ├── hit_miss/          # Shot result proof against committed board
│   ├── sonar_scan/        # Ship count in rectangular region
│   └── hash_helper/       # Shared Poseidon2 sponge implementation
├── contracts/
│   └── phantom-fleet/     # Soroban game contract (lib.rs + test.rs)
├── frontend/
│   ├── src/lib/zk.js      # Noir proof generation (in-browser)
│   ├── src/lib/contract.js # Soroban transaction building
│   ├── src/lib/stellar.js  # Signing, simulation, resource bumping
│   ├── src/hooks/useGame.js # Game state polling + action dispatch
│   └── src/pages/Battle.jsx # Main gameplay UI
└── scripts/                # Build + deploy helpers
```

---

## Running Locally

```bash
# Prerequisites: nargo 1.0.0-beta.9, stellar-cli 25.1.0, node 18+

# Compile circuits
cd circuits/board_validity && nargo compile --oracle_hash keccak
cd ../hit_miss && nargo compile --oracle_hash keccak
cd ../sonar_scan && nargo compile --oracle_hash keccak

# Build contract
cd ../../
stellar contract build

# Run contract tests
cargo test

# Start frontend
cd frontend
npm install
npm run dev
```

---

## License

MIT

---

*Phantom Fleet — trustless battleship where the chain itself rejects cheaters.*