# Phantom Fleet — Implementation Plan

> **Living document. Each phase ends with a git commit.**
> Started: Feb 19, 2026 | Deadline: Feb 23, 2026 18:00 UTC

---

## Overview

We have a Base44-generated frontend (React/Vite/Tailwind) with mocked everything.
We need to build the real stack underneath it and rewire the frontend.

### What Exists
- ✅ Frontend UI shell (pages: Lobby, ShipPlacement, Battle, ProofLog)
- ✅ Game components (BattleGrid, GridCell, ShipPalette, SonarOverlay, etc.)
- ✅ Game engine with correct game logic (placement validation, hit/miss, win condition)
- ✅ Entity schemas (GameSession, Shot)
- ✅ Beautiful CSS theme and animations

### What's Missing
- ❌ Noir ZK circuits (board validity, hit/miss, sonar scan)
- ❌ Soroban game contract
- ❌ UltraHonk verifier deployment
- ❌ Game Hub integration (start_game / end_game)
- ❌ Client-side proof generation (bb.js / WASM)
- ❌ Stellar wallet connection (Freighter / dev wallets)
- ❌ On-chain state management (replace Base44 entities)
- ❌ Real Poseidon2 hashing
- ❌ Real-time game state sync between players

---

## Phase 0: Project Scaffold & Initial Commit
**Goal:** Clean project structure, git initialized, Base44 frontend committed as baseline.

### Tasks
- [ ] Create proper project directory structure
- [ ] Initialize the frontend properly (ensure `npm install` works, `npm run dev` starts)
- [ ] Remove Base44 SDK dependencies (replace with local state for now)
- [ ] Create placeholder directories for contracts and circuits
- [ ] Write initial README.md
- [ ] Set up `.gitignore`

### Directory Structure After Phase 0
```
phantom-fleet/
├── README.md
├── IMPLEMENTATION_PLAN.md
├── .gitignore
├── contracts/
│   └── phantom-fleet/
│       ├── Cargo.toml
│       └── src/
│           └── lib.rs          # Stub
├── circuits/
│   ├── board_validity/
│   │   └── src/
│   │       └── main.nr         # Stub
│   ├── hit_miss/
│   │   └── src/
│   │       └── main.nr         # Stub
│   └── sonar_scan/
│       └── src/
│           └── main.nr         # Stub
├── frontend/
│   ├── package.json            # Cleaned (no @base44/sdk)
│   ├── vite.config.js
│   ├── index.html
│   ├── src/
│   │   ├── App.jsx
│   │   ├── Layout.jsx
│   │   ├── globals.css
│   │   ├── pages/
│   │   │   ├── Lobby.jsx
│   │   │   ├── ShipPlacement.jsx
│   │   │   ├── Battle.jsx
│   │   │   └── ProofLog.jsx
│   │   ├── components/
│   │   │   ├── game/           # Existing game components
│   │   │   └── ui/             # Radix UI primitives
│   │   ├── lib/
│   │   │   ├── stellar.js      # Stellar SDK + wallet connection
│   │   │   ├── zk.js           # ZK proof generation (bb.js)
│   │   │   └── game-state.js   # Local game state management
│   │   └── hooks/
│   │       ├── useWallet.js    # Stellar wallet hook
│   │       └── useGame.js      # Game state hook
│   └── public/
│       └── circuits/           # Compiled circuit artifacts (later)
└── scripts/
    ├── deploy.sh               # Deploy contracts to testnet
    └── build-circuits.sh       # Compile Noir circuits + generate VKs
```

### Commit Message
```
feat: phase 0 — project scaffold with Base44 frontend baseline

- Clean project structure with contracts/, circuits/, frontend/ dirs
- Frontend builds and runs locally (Base44 deps removed)
- Placeholder stubs for Noir circuits and Soroban contract
- .gitignore, README, implementation plan
```

---

## Phase 1: Noir ZK Circuits
**Goal:** Three working Noir circuits that compile, generate proofs, and can be verified.

### Why First?
The circuits define the public/private input interface that both the smart contract and frontend must conform to. They're the foundation everything else is built on.

### Tasks

#### 1A. Hit/Miss Circuit (simplest — start here)
- [ ] Write `circuits/hit_miss/src/main.nr`
  - Private inputs: `board: [u8; 64]`, `salt: Field`
  - Public inputs: `board_hash: pub Field`, `x: pub u32`, `y: pub u32`, `result: pub u8`
  - Logic: verify Poseidon2(board, salt) == board_hash, verify board[y*8+x] == result
- [ ] Create `circuits/hit_miss/Nargo.toml`
- [ ] Compile: `cd circuits/hit_miss && nargo compile`
- [ ] Generate test witness + proof: `bb prove --scheme ultra_honk --oracle_hash keccak`
- [ ] Generate VK: `bb write_vk --scheme ultra_honk --oracle_hash keccak`
- [ ] Verify locally: `bb verify --scheme ultra_honk --oracle_hash keccak`

#### 1B. Board Validity Circuit
- [ ] Write `circuits/board_validity/src/main.nr`
  - Private inputs: `board: [u8; 64]`, `salt: Field`
  - Public inputs: `board_hash: pub Field`
  - Logic:
    - Each cell is 0 or 1
    - Total occupied cells == 17
    - Ships are contiguous (horizontal or vertical), correct sizes (5,4,3,3,2)
    - No overlaps (enforced by cell count + contiguity)
    - Poseidon2(board, salt) == board_hash
- [ ] Compile + test + generate VK
- [ ] **Note:** Ship contiguity validation is the hardest part. Approach:
  - Encode ships as (start_row, start_col, direction, length) × 5
  - Verify each ship's cells match the board array
  - Verify no two ships overlap
  - This avoids flood-fill (complex in circuits)

#### 1C. Sonar Scan Circuit
- [ ] Write `circuits/sonar_scan/src/main.nr`
  - Private inputs: `board: [u8; 64]`, `salt: Field`
  - Public inputs: `board_hash: pub Field`, `x1: pub u32`, `y1: pub u32`, `x2: pub u32`, `y2: pub u32`, `count: pub u32`
  - Logic: verify hash, count ship cells in rectangular region, assert == count
- [ ] Compile + test + generate VK

#### 1D. Build Script
- [ ] Write `scripts/build-circuits.sh` that compiles all 3 circuits, generates VKs and test proofs
- [ ] Copy VK files to locations needed by contract deployment
- [ ] Copy compiled circuit JSON to `frontend/public/circuits/` for bb.js

### Commit Message
```
feat: phase 1 — Noir ZK circuits (board validity, hit/miss, sonar scan)

- Three Noir circuits compiled with nargo 1.0.0-beta.9
- VKs generated with bb v0.87.0 (ultra_honk, keccak oracle)
- Local proof generation and verification working
- Build script for reproducible circuit compilation
```

---

## Phase 2: Soroban Game Contract
**Goal:** Deployed Soroban contract on Stellar Testnet with Game Hub integration.

### Tasks

#### 2A. Contract Implementation
- [ ] Write `contracts/phantom-fleet/src/lib.rs` following number-guess pattern:
  ```
  Data Types:
  - Game { player1, player2, board hashes, commitments, hits, turn, status, winner }
  - Shot { attacker, x, y, hit }
  - SonarRequest { attacker, x1, y1, x2, y2 }
  - GameStatus { Setup, Active, Ended }
  - DataKey { Game(u32), GameHubAddress, Admin, VerifierBoardAddr, VerifierShotAddr, VerifierSonarAddr }
  
  Functions:
  - __constructor(env, admin, game_hub, verifier_board, verifier_shot, verifier_sonar)
  - start_game(env, session_id, player1, player2, player1_points, player2_points)
  - commit_board(env, session_id, player, board_hash, proof)
      → Calls verifier_board.verify_proof(public_inputs, proof)
      → Stores board_hash on success
  - fire_shot(env, session_id, attacker, x, y)
      → Records pending shot, waits for response
  - respond_shot(env, session_id, defender, hit, proof)
      → Calls verifier_shot.verify_proof(public_inputs, proof)
      → Updates game state, checks win condition
  - request_sonar(env, session_id, attacker, x1, y1, x2, y2)
      → Records pending sonar request
  - respond_sonar(env, session_id, defender, count, proof)
      → Calls verifier_sonar.verify_proof(public_inputs, proof)
      → Returns count to attacker
  - get_game(env, session_id)
  - get_pending_action(env, session_id) → What the current defender needs to do
  ```

#### 2B. Game Hub Integration
- [ ] Implement GameHubClient trait (same as number-guess)
- [ ] Call `start_game()` with both player auth
- [ ] Call `end_game()` when hits == 17 (win condition)
- [ ] Game Hub address: `CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG`

#### 2C. Verifier Integration
- [ ] Define verifier contract client interface:
  ```rust
  #[contractclient(name = "VerifierClient")]
  pub trait Verifier {
      fn verify_proof(env: Env, public_inputs: Vec<Val>, proof_bytes: Bytes) -> bool;
  }
  ```
- [ ] Store 3 verifier contract addresses (one per circuit VK)
- [ ] Cross-contract calls in commit_board, respond_shot, respond_sonar

#### 2D. Unit Tests
- [ ] Write `contracts/phantom-fleet/src/test.rs` with MockGameHub + MockVerifier
- [ ] Test: complete game flow (start → commit → shots → win → end_game)
- [ ] Test: invalid proof rejection
- [ ] Test: wrong turn rejection
- [ ] Test: self-play rejection
- [ ] Test: sonar scan flow

#### 2E. Deploy
- [ ] Build: `stellar contract build --optimize`
- [ ] Deploy 3 UltraHonk verifier instances (one per VK) to Testnet
  - Clone `rs-soroban-ultrahonk`, build, deploy with each VK
- [ ] Deploy phantom-fleet contract with constructor args (admin, game_hub, 3 verifier addrs)
- [ ] Test with `stellar contract invoke` CLI
- [ ] Record all contract IDs

### Commit Message
```
feat: phase 2 — Soroban game contract with Game Hub + ZK verifier integration

- Full game contract: start, commit_board, fire_shot, respond_shot, sonar
- Game Hub start_game/end_game integration
- Cross-contract calls to UltraHonk verifier for proof verification
- Unit tests with mock Game Hub and mock verifier
- Deployed to Stellar Testnet
- Contract IDs recorded in deployment.json
```

---

## Phase 3: Frontend — Stellar Integration Layer
**Goal:** Replace Base44 backend with Stellar/Soroban. Wallet connection, contract calls, proof generation.

### Tasks

#### 3A. Stellar Wallet Connection
- [ ] Install `@stellar/stellar-sdk` and `@stellar/freighter-api`
- [ ] Create `src/lib/stellar.js`:
  - `connectWallet()` — connect Freighter, get public key
  - `getServer()` — Soroban RPC server instance
  - `buildTransaction()` — helper for contract invocations
  - `signAndSubmit()` — sign with Freighter, submit, poll result
- [ ] Create `src/hooks/useWallet.js`:
  - State: connected, publicKey, connecting
  - Auto-detect Freighter on mount
- [ ] Create `src/components/game/WalletButton.jsx`:
  - "Connect Wallet" / truncated address display
  - Replace Base44 auth in Layout.jsx

#### 3B. Contract Bindings
- [ ] Generate TypeScript bindings: `stellar contract bindings typescript`
- [ ] Or manually create `src/lib/contract.js`:
  - `startGame(sessionId, player1, player2)`
  - `commitBoard(sessionId, boardHash, proof)`
  - `fireShot(sessionId, x, y)`
  - `respondShot(sessionId, hit, proof)`
  - `requestSonar(sessionId, x1, y1, x2, y2)`
  - `respondSonar(sessionId, count, proof)`
  - `getGame(sessionId)`
  - `getPendingAction(sessionId)`

#### 3C. Client-Side ZK Proof Generation
- [ ] Install `@aztec/bb.js` (or bundle pre-built WASM)
- [ ] Create `src/lib/zk.js`:
  - `initCircuits()` — load compiled circuit JSON from /public/circuits/
  - `computeBoardHash(board, salt)` — Poseidon2 hash matching Noir circuit
  - `generateBoardValidityProof(board, salt, boardHash)` → Uint8Array
  - `generateHitMissProof(board, salt, boardHash, x, y, result)` → Uint8Array
  - `generateSonarProof(board, salt, boardHash, x1, y1, x2, y2, count)` → Uint8Array
- [ ] Board + salt stored in IndexedDB (not localStorage) per player per session
- [ ] Progress callbacks for UI ("Generating proof... 60%")

#### 3D. Game State Management
- [ ] Create `src/lib/game-state.js`:
  - Poll contract state via `getGame(sessionId)` every 3-5 seconds
  - Local board stored in IndexedDB
  - Derive UI state from on-chain state + local board
  - Handle state transitions (waiting → placement → battle → finished)
- [ ] Create `src/hooks/useGame.js`:
  - Wraps game-state.js with React state
  - Provides: game, myBoard, pendingAction, isMyTurn, fire(), sonar(), respond()

### Commit Message
```
feat: phase 3 — Stellar integration layer (wallet, contracts, ZK proofs)

- Freighter wallet connection with useWallet hook
- Contract invocation helpers for all game actions
- Client-side ZK proof generation via bb.js WASM
- Game state polling from Soroban contract
- IndexedDB for private board storage
```

---

## Phase 4: Frontend — Rewire UI to Real Backend
**Goal:** Connect existing UI components to the real Stellar/ZK backend. Playable end-to-end.

### Tasks

#### 4A. Lobby Page
- [ ] Remove Base44 entity CRUD
- [ ] "Create Game" → calls contract `start_game()` (needs both players)
  - Alternative flow: Player 1 shares session ID, Player 2 joins, then start_game is called
  - May need a simple off-chain matchmaking (could keep Base44 entities for lobby only, or use a simple relay)
- [ ] "Join Game" → enters session ID, triggers contract interaction
- [ ] List games from contract (or a simple indexer)

#### 4B. Ship Placement Page
- [ ] Keep existing placement UI (BattleGrid + ShipPalette) — it works great
- [ ] "Commit Board" button now:
  1. Generate random salt
  2. Compute real Poseidon2 hash via zk.js
  3. Generate board validity proof via bb.js
  4. Call contract `commit_board(sessionId, boardHash, proof)`
  5. Store board + salt in IndexedDB
  6. Show ProofStatusModal with real tx link
- [ ] Wait for opponent to commit → transition to Battle

#### 4C. Battle Page
- [ ] Replace mock game logic with contract state
- [ ] "Fire Shot" → calls contract `fire_shot(sessionId, x, y)`
- [ ] Opponent's browser detects pending shot → auto-generates hit/miss proof → calls `respond_shot()`
- [ ] "Sonar Scan" → calls contract `request_sonar(sessionId, x1, y1, x2, y2)`
- [ ] Opponent's browser generates sonar proof → calls `respond_sonar()`
- [ ] State polling updates grids in real-time
- [ ] Win detection → contract calls end_game() → show winner screen
- [ ] Remove DevWalletSwitcher (each player is a separate browser/wallet)

#### 4D. Proof Log Page
- [ ] Read proof verification events from contract/chain
- [ ] Real Stellar Explorer links for each verified proof
- [ ] Stats from actual on-chain data

#### 4E. Two-Player Testing
- [ ] Test with two browser windows, two Freighter wallets (testnet accounts)
- [ ] Full game flow: create → join → place ships → battle → win
- [ ] Verify all proofs on-chain via Stellar Expert

### Commit Message
```
feat: phase 4 — frontend rewired to Soroban + ZK (end-to-end playable)

- Lobby creates/joins games via Soroban contract
- Ship placement generates real ZK board validity proof
- Battle fires shots with on-chain ZK hit/miss verification
- Sonar scan with ZK proof of ship count
- Two-player testing with Freighter wallets
- Real Stellar Explorer links for all proofs
```

---

## Phase 5: Polish & Submission
**Goal:** Production-quality demo, documentation, video, submission.

### Tasks

#### 5A. UI Polish
- [ ] Loading states for all contract interactions
- [ ] Error handling with user-friendly messages
- [ ] Responsive design check
- [ ] Smooth animations during proof generation
- [ ] Game over screen with final stats + tx links

#### 5B. Documentation
- [ ] README.md with:
  - Project overview + screenshot
  - "The Sonar Scan: A ZK-Native Mechanic" explanation
  - Architecture diagram (ASCII or image)
  - Setup & run instructions
  - Contract addresses (Testnet)
  - Tech stack
  - Video demo link
- [ ] Code comments on key files

#### 5C. Video Demo
- [ ] Script: intro (30s) → ship placement + commit (30s) → battle with ZK proofs (60s) → sonar scan moment (30s) → endgame + proof log (30s)
- [ ] Screen record two browser windows side by side
- [ ] Show Stellar Expert for on-chain proof verification
- [ ] 2-3 minutes total
- [ ] Upload to YouTube/Loom

#### 5D. Submission
- [ ] Push to public GitHub repo
- [ ] Verify all contract addresses accessible on Stellar Testnet
- [ ] Submit on DoraHacks with:
  - GitHub repo link
  - Video demo link
  - Description highlighting the sonar scan mechanic
  - Contract addresses
- [ ] Final test: fresh clone → can someone play the game?

### Commit Message
```
feat: phase 5 — polish, documentation, and submission prep

- README with architecture diagram and setup instructions
- Contract addresses documented
- UI polish and error handling
- Ready for DoraHacks submission
```

---

## Decision Log

| # | Decision | Rationale | Date |
|---|----------|-----------|------|
| 1 | Start with Noir/UltraHonk, not RISC Zero | Primary path per PRD. Sudoku example proves it works on Stellar. RISC Zero is fallback. | Feb 19 |
| 2 | 3 separate verifier instances (not multi-VK) | `rs-soroban-ultrahonk` sets VK at deploy time (immutable). One verifier per circuit. | Feb 19 |
| 3 | Keep Base44 UI components, replace data layer | The UI is solid. Only the data flow needs to change (Base44 entities → Soroban contract). | Feb 19 |
| 4 | Board validity uses ship-parameter encoding | Instead of flood-fill (expensive in circuits), encode ships as (row, col, dir, len) tuples. Verify they produce the board array. | Feb 19 |
| 5 | 8×8 grid (not 4×4 MVP) | We have 4 days. 8×8 is the PRD target and more impressive. Fall back to 4×4 only if circuits blow up. | Feb 19 |
| 6 | IndexedDB for private board storage | More robust than localStorage. Per-player, per-session isolation. Survives page reload. | Feb 19 |
| 7 | Polling for game state (not WebSocket) | Simpler. 3-5 second poll interval is fine for turn-based gameplay. Contract is source of truth. | Feb 19 |

---

## Risk Mitigation Checkpoints

| After Phase | Check | Fallback |
|---|---|---|
| Phase 1 | Do all 3 circuits compile and generate valid proofs? | Simplify to 4×4 grid, or drop sonar circuit. Hit/miss alone is a valid submission. |
| Phase 1 | Is proof generation time acceptable (<10s)? | Reduce circuit complexity. Pre-compute witnesses. |
| Phase 2 | Does the verifier contract accept proofs on Testnet? | If limits exceeded, use `--limits unlimited` on localnet, or pivot to RISC Zero. |
| Phase 2 | Does cross-contract call to verifier work? | If gas too high, verify proofs off-chain and submit only the result (weaker but functional). |
| Phase 3 | Does bb.js work in browser? | Fall back to CLI proof generation with a local proxy server. |
| Phase 4 | Can two players complete a full game? | Simplify: fewer shots needed to win, smaller grid, skip sonar. |

---

## Contract Addresses (fill in as deployed)

| Contract | Address | Network |
|---|---|---|
| Game Hub | `CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG` | Testnet |
| UltraHonk Verifier (Board) | `TBD` | Testnet |
| UltraHonk Verifier (Shot) | `TBD` | Testnet |
| UltraHonk Verifier (Sonar) | `TBD` | Testnet |
| Phantom Fleet Game | `TBD` | Testnet |

---

## Toolchain Versions

| Tool | Version | Purpose |
|---|---|---|
| `nargo` | 1.0.0-beta.9 | Noir compiler |
| `bb` (barretenberg) | v0.87.0 | UltraHonk prover, VK generator |
| `stellar` CLI | latest | Contract build, deploy, invoke |
| Rust | stable (1.80+) | Soroban contract development |
| `wasm32v1-none` | target | Soroban WASM compilation |
| Node.js | 18+ | Frontend build |
| React | 18 | Frontend framework |
| Vite | 6 | Frontend bundler |

---

## Time Budget (4 days)

| Day | Phase | Hours | Notes |
|-----|-------|-------|-------|
| **Feb 19 (Thu)** | Phase 0 + Phase 1 | 10-12h | Scaffold + all 3 circuits compiled and tested |
| **Feb 20 (Fri)** | Phase 2 | 10-12h | Contract deployed, verifiers deployed, end-to-end CLI test |
| **Feb 21 (Sat)** | Phase 3 + Phase 4 | 12-14h | Frontend rewired, two-player playable |
| **Feb 22 (Sun)** | Phase 4 (finish) + Phase 5 | 10-12h | Polish, README, video, submit |

**Buffer:** Phase 5 has flex time. If Phase 1-2 take longer, we can compress polish.

---

> **Next Action:** Start Phase 0 — scaffold the project, clean the frontend, make the initial commit.
