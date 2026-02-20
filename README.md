# Phantom Fleet — ZK Battleship on Stellar

> Two-player naval strategy game where ZK proofs enforce honest gameplay and enable novel mechanics impossible without zero-knowledge cryptography.

## 🎮 Overview

Phantom Fleet is a Battleship game where:
- **Every shot response is a verified ZK proof** — not trust-the-server
- **Board commitments are cryptographically sealed** with Poseidon2 hashes
- **Sonar Scan** — a ZK-native mechanic that reveals "how many ships are in this zone?" without revealing positions

Built for the **ZK Gaming on Stellar** hackathon.

## 🏗️ Architecture

```
┌─────────────┐         ┌──────────────────┐         ┌─────────────┐
│  Player A   │         │  Stellar Testnet  │         │  Player B   │
│  (Frontend) │         │                   │         │  (Frontend) │
└──────┬──────┘         │  ┌────────────┐   │         └──────┬──────┘
       │                │  │ Game Hub   │   │                │
       │                │  └────────────┘   │                │
       │                │  ┌────────────┐   │                │
       │  commit_board  │  │ Phantom    │   │  commit_board  │
       │───────────────►│  │ Fleet      │   │◄───────────────│
       │  fire_shot     │  │ Contract   │   │  respond_shot  │
       │───────────────►│  └──────┬─────┘   │◄───────────────│
       │                │         │         │                │
       │                │  ┌──────┴─────┐   │                │
       │                │  │ UltraHonk  │   │                │
       │                │  │ Verifiers  │   │                │
       │                │  └────────────┘   │                │
       │                │                   │                │
```

## 📁 Project Structure

```
phantom-fleet/
├── circuits/                 # Noir ZK circuits
│   ├── board_validity/       # Proves fleet placement is valid
│   ├── hit_miss/             # Proves shot result is correct
│   └── sonar_scan/           # Proves ship count in a region
├── contracts/                # Soroban smart contracts
│   └── phantom-fleet/        # Game contract + Game Hub integration
├── frontend/                 # React/Vite frontend
│   └── src/
│       ├── pages/            # Lobby, ShipPlacement, Battle, ProofLog
│       ├── components/game/  # Grid, ships, sonar, proof modals
│       └── lib/              # Stellar SDK, ZK proof gen, game state
└── scripts/                  # Build + deploy scripts
```

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| ZK Circuits | Noir (nargo 1.0.0-beta.9) + Barretenberg UltraHonk |
| On-Chain Verifier | rs-soroban-ultrahonk |
| Game Contract | Soroban (Rust) |
| Frontend | React 18 + Vite + TailwindCSS |
| Network | Stellar Testnet (Protocol 25) |

## 🚀 Setup & Run

```bash
# Frontend
cd frontend
npm install
npm run dev

# Circuits (requires nargo + bb)
./scripts/build-circuits.sh

# Contract (requires stellar CLI + Rust)
cd contracts/phantom-fleet
stellar contract build
```

## 📋 Development Status

See [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) for the detailed phase-by-phase plan.

## 📜 License

MIT