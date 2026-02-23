#!/usr/bin/env bash
# e2e-commit-board.sh — Full test: start_game + commit_board on testnet
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE="deployer"
NETWORK="testnet"

PHANTOM_FLEET="CBNFUIACFNV6P747MTITRBKR2CUREIPBELQRTLZCFQQF3D7ZXTJWHQVB"
PLAYER1=$(stellar keys address deployer)
PLAYER2=$(stellar keys address player2-test)
SESSION_ID=10001

BOARD_PI="$ROOT/circuits/board_validity/target/public_inputs"
BOARD_PROOF="$ROOT/circuits/board_validity/target/proof"

PI_HEX=$(xxd -p "$BOARD_PI" | tr -d '\n')
PROOF_HEX=$(xxd -p "$BOARD_PROOF" | tr -d '\n')

echo "============================================"
echo "  E2E: start_game + commit_board"
echo "============================================"
echo "  Contract:   $PHANTOM_FLEET"
echo "  Player1:    $PLAYER1"
echo "  Player2:    $PLAYER2"
echo "  Session:    $SESSION_ID"
echo "  Board hash: $PI_HEX"
echo ""

# Step 1: start_game (submit for real)
echo "--- [1/2] start_game (submit tx) ---"
START_RESULT=$(stellar contract invoke \
  --id "$PHANTOM_FLEET" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  -- \
  start_game \
  --session_id "$SESSION_ID" \
  --player1 "$PLAYER1" \
  --player2 "$PLAYER2" \
  --player1_points 100 \
  --player2_points 100 2>&1) || true

echo "  Result: $START_RESULT"
echo ""

if echo "$START_RESULT" | grep -qi "error"; then
  echo "  ❌ start_game failed. Cannot proceed to commit_board."
  exit 1
fi
echo "  ✅ Game started!"
echo ""

# Step 2: commit_board (submit for real)
echo "--- [2/2] commit_board (submit tx) ---"
COMMIT_RESULT=$(stellar contract invoke \
  --id "$PHANTOM_FLEET" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  -- \
  commit_board \
  --session_id "$SESSION_ID" \
  --player "$PLAYER1" \
  --board_hash "$PI_HEX" \
  --public_inputs "$PI_HEX" \
  --proof_bytes "$PROOF_HEX" 2>&1) || true

echo "  Result: $COMMIT_RESULT"
echo ""

if echo "$COMMIT_RESULT" | grep -qi "error"; then
  echo "  ❌ commit_board failed."
  echo ""
  echo "  Debugging: trying with --send no first..."
  SIM_RESULT=$(stellar contract invoke \
    --id "$PHANTOM_FLEET" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    --send no \
    -- \
    commit_board \
    --session_id "$SESSION_ID" \
    --player "$PLAYER1" \
    --board_hash "$PI_HEX" \
    --public_inputs "$PI_HEX" \
    --proof_bytes "$PROOF_HEX" 2>&1) || true
  echo "  Simulation: $SIM_RESULT"
else
  echo "  ✅ Board committed on-chain! ZK proof verified!"
fi

echo ""
echo "============================================"
echo "  E2E Test Complete"
echo "============================================"
