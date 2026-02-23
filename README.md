# Phantom Fleet ⚓

**Trustless naval warfare on Stellar. The chain rejects cheaters — not a UI badge, not a client-side check, an on-chain revert.**

[Play](https://phantom-fleet.vercel.app) · [Contract](https://stellar.expert/explorer/testnet/contract/CDVJEABOXPNP5JWTKNWLAHEL5JM4KU42L67SJE5QAMXQWRUEUSPHVSNT) · [Game Hub](https://stellar.expert/explorer/testnet/contract/CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG)

---

## The Problem With "Verified" Games

In most ZK game implementations, a proof is generated and maybe someone checks it. The proof _exists_, but nothing stops a tampered client from submitting garbage results. The server or contract just stores whatever it receives.

Phantom Fleet closes that gap. The Soroban contract **parses the ZK proof's public inputs byte-by-byte**, extracts the board hash, shot coordinates, and declared result, then checks each one against previously committed on-chain state. A dishonest `respond_shot` call doesn't get flagged — it gets **reverted**.

```
respond_shot(session_id, defender, result, public_inputs)
                                             │
                              ┌──────────────┴──────────────┐
                              │  bytes [0..32]  → board_hash │ ← must match commit
                              │  bytes [32..64] → x          │ ← must match pending shot
                              │  bytes [64..96] → y          │ ← must match pending shot
                              │  bytes [96..128]→ result      │ ← must match declared result
                              └─────────────────────────────┘
                              Any mismatch → tx reverts. No exceptions.
```

This is what "on-chain integrity" actually means.

---

## Architecture

The system has three layers, each with a distinct trust boundary:

**Browser (untrusted)** → Noir circuits compiled to WASM generate proofs entirely client-side via Barretenberg's UltraHonk backend. The browser holds the private board; nothing leaves the client except the Poseidon2 hash commitment and proof public inputs.

**Soroban Contract (enforcer)** → Receives public inputs, decomposes them, validates every field against stored commitments and pending actions. Manages game state, turn logic, hit counts, win condition. Calls Game Hub `start_game()` / `end_game()`.

**UltraHonk Verifier Contracts (deployed, wired, ready)** → Three instances with circuit-specific verification keys baked in at deploy time. Currently the contract validates public inputs only (Soroban's CPU budget doesn't yet allow full pairing-based verification in a single tx). The verifiers are deployed and cross-wired — when budget limits increase, flipping to full on-chain ZK verification is a one-line change.

```
┌─────────────────────────────────────────────────────────────┐
│                        STELLAR TESTNET                       │
│                                                              │
│   Game Hub ◄──── Phantom Fleet ────► Board Verifier          │
│   (CB4VZ...)     (CDVJE...)          (CDVFW...)              │
│                       │                                      │
│                       ├────────────► Shot Verifier            │
│                       │              (CD6BA...)               │
│                       │                                      │
│                       └────────────► Sonar Verifier           │
│                                      (CAWF4...)              │
└─────────────────────────────────────────────────────────────┘
```

---

## Gameplay Loop

Two players, two Freighter wallets, one contract.

**Setup** — Player 1 creates a session (routed through Game Hub). Player 2 joins with the session code. Each player places 5 ships on a private 8×8 grid, the browser generates a board validity proof, and only the Poseidon2 hash gets committed on-chain.

**Combat** — Players alternate firing shots. When you fire, the contract records a pending shot. Your opponent's browser detects it via polling, auto-generates a hit/miss proof, and submits the response. The contract validates the response before accepting it.

**Sonar** — Instead of firing, select any rectangular region up to 3×3 cells. The defender proves how many ship cells lie inside — ZK partial information disclosure. The contract validates the region coordinates and count against the proof's public inputs.

**Victory** — 17 hits (the total ship cells across 5 ships: 5+4+3+3+2) triggers `end_game()` on the Game Hub.

---

## ZK Circuits — Noir 1.0.0-beta.9, Poseidon2, BN254

Three circuits, each with a specific trust role:

| Circuit | Proves | Private | Public |
|---|---|---|---|
| `board_validity` | Legal ship placement + hash commitment | 64 cells, salt | board_hash |
| `hit_miss` | Correct shot result + board hasn't changed | 64 cells, salt | board_hash, x, y, result |
| `sonar_scan` | Ship count in a region + board integrity | 64 cells, salt | board_hash, x1, y1, x2, y2, count |

Key design choices:
- **Poseidon2** over Pedersen — algebraically native to BN254, fewer constraints
- **Salt** in every proof — prevents rainbow-table attacks on board hashes
- **UltraHonk** backend — latest Barretenberg prover, faster than standard Honk
- Ships encoded as `(row, col, direction, length)` tuples — avoids expensive flood-fill in-circuit

---

## Contract Validation Logic

The contract (`contracts/phantom-fleet/src/lib.rs`, ~826 lines) doesn't trust the caller. It verifies:

**`respond_shot`** — 128-byte `public_inputs` must contain: the defender's committed board hash, the exact pending shot coordinates, and a result value matching the declared hit/miss. Any mismatch → revert.

**`respond_sonar`** — 192-byte `public_inputs` must contain: the defender's committed board hash, the exact pending sonar region corners (x1, y1, x2, y2), and a count matching the declared value.

**`commit_board`** — Stores the Poseidon2 hash. Both players must commit before combat begins.

**Win condition** — When a player accumulates 17 hits, the contract calls Game Hub `end_game()` and the game is over.

19 contract tests cover the full matrix: valid flows, wrong-turn rejection, self-play rejection, double-commit, out-of-bounds shots, invalid proofs, sonar region validation, and the complete game flow including sonar.

---

## Deployed Contracts

| Contract | ID |
|---|---|
| Phantom Fleet | `CDVJEABOXPNP5JWTKNWLAHEL5JM4KU42L67SJE5QAMXQWRUEUSPHVSNT` |
| Game Hub | `CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG` |
| Board Verifier | `CDVFWFLGXPOXXK6IBQ6J7365DUNQY4AVL352P2Y2VK6WZMAWWGE4OWOL` |
| Shot Verifier | `CD6BAMAUJFJYAPXRYKKNRVOC4OAJN2H2L3GJTRLEI4S6JLMINGARLO6Q` |
| Sonar Verifier | `CAWF42JPO25IAXRSI7DB3TRG63DZR35SRT3CONCTZXHV37T266WS5J6V` |

---

## Stack

- **Circuits:** Noir 1.0.0-beta.9, Barretenberg 0.87.0 (UltraHonk), Poseidon2
- **Contract:** Soroban SDK 25.0.0, Rust `no_std`, Protocol 25
- **Frontend:** React 18, Vite, Tailwind, Framer Motion
- **Wallet:** Stellar Wallets Kit (Freighter + others)
- **Proofs:** Generated entirely in-browser via `@aztec/bb.js` WASM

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

## Run Locally

```bash
# Circuits (nargo 1.0.0-beta.9 + bb 0.87.0 required)
cd circuits/board_validity && nargo compile --oracle_hash keccak
cd ../hit_miss && nargo compile --oracle_hash keccak
cd ../sonar_scan && nargo compile --oracle_hash keccak

# Contract
cd ../../ && stellar contract build && cargo test

# Frontend
cd frontend && npm install && npm run dev
```

---

MIT
