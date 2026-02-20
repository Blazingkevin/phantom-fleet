#!/bin/bash
# Deploy contracts to Stellar Testnet
# Requires: stellar CLI, Rust + wasm32v1-none target

set -e

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "=== Building Soroban contracts ==="
cd "$PROJECT_ROOT/contracts/phantom-fleet"
stellar contract build --optimize

echo ""
echo "=== Deployment ==="
echo "TODO: Phase 2"
echo "1. Deploy 3 UltraHonk verifier instances (board, shot, sonar VKs)"
echo "2. Deploy phantom-fleet contract"
echo "3. Record contract IDs"
