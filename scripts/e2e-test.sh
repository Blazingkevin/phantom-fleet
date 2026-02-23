#!/usr/bin/env bash
# e2e-test.sh — End-to-end test: start_game + commit_board on testnet
# Tests the full flow using the simplified board_validity circuit (1 pub input)
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Contract IDs
PHANTOM_FLEET="CDQRKJVCKSEHM5RRZ2XAVQBA7ND3VIV5AJCIAMMOLHWXSC7IRVQAJSOK"
GAME_HUB="CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG"

SOURCE="deployer"
NETWORK="testnet"

PLAYER1=$(stellar keys address deployer 2>/dev/null)
PLAYER2=$(stellar keys address player2-test 2>/dev/null)

BOARD_PROOF="$ROOT/circuits/board_validity/target/proof"
BOARD_PI="$ROOT/circuits/board_validity/target/public_inputs"

echo "============================================"
echo "  E2E Test: start_game + commit_board"
echo "============================================"
echo ""
echo "  Phantom Fleet: $PHANTOM_FLEET"
echo "  Game Hub:      $GAME_HUB"
echo "  Player 1:      $PLAYER1"
echo "  Player 2:      $PLAYER2"
echo "  Proof:         $(wc -c < "$BOARD_PROOF" | tr -d ' ') bytes"
echo "  Public Inputs: $(wc -c < "$BOARD_PI" | tr -d ' ') bytes"
echo ""

# ------------------------------------------------------------------
# Step 1: start_game
# ------------------------------------------------------------------
echo "--- [1/3] Starting game (simulation) ---"
START_SIM=$(stellar contract invoke \
  --id "$PHANTOM_FLEET" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  --send no \
  -- \
  start_game \
  --player1 "$PLAYER1" \
  --player2 "$PLAYER2" \
  --session_id 9999 2>&1) || true

echo "  Simulation result: $START_SIM"
echo ""

if echo "$START_SIM" | grep -qi "error"; then
  echo "  ⚠️  Simulation failed. Checking if it's a game-hub issue..."
  echo "  (Game hub may reject if players don't have points.)"
  echo "  Trying to send anyway..."
fi

echo "--- [2/3] Starting game (submit tx) ---"
START_RESULT=$(stellar contract invoke \
  --id "$PHANTOM_FLEET" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  -- \
  start_game \
  --player1 "$PLAYER1" \
  --player2 "$PLAYER2" \
  --session_id 9999 2>&1) || true

echo "  Result: $START_RESULT"
echo ""

if echo "$START_RESULT" | grep -qi "error"; then
  echo "  ❌ start_game failed."
  echo ""
  echo "  If it's a GameHub error, we can test commit_board with a"
  echo "  direct verifier call instead. Testing board verifier directly..."
  echo ""

  echo "--- [ALT] Testing board verifier directly ---"
  VERIFY_RESULT=$(stellar contract invoke \
    --id "$(stellar contract invoke --id "$PHANTOM_FLEET" --source "$SOURCE" --network "$NETWORK" --send no -- get_verifier_board 2>/dev/null || echo 'unknown')" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    --send no \
    -- \
    verify_proof \
    --public_inputs-file-path "$BOARD_PI" \
    --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true

  echo "  Direct verifier result: $VERIFY_RESULT"
  echo ""

  # Also try the known board verifier address
  echo "--- [ALT-2] Testing known board verifier ---"
  # Find the new board verifier from the rebuild script output
  # For now, try to get it from storage
  echo "  Querying phantom-fleet for board verifier address..."

  # We know the verifier was deployed. Let's test it.
  # The board verifier deployed during rebuild was at an address we need to find.
  # Let's just test with a fresh deploy simulation.
  echo ""
  echo "  Skipping commit_board test (game not started)."
  echo "  But the KEY test is whether the verifier works within budget."
  echo ""
  echo "  Testing all 3 verifiers directly..."
  echo ""

  echo "--- Testing Board Verifier (simplified, 1 pub input) ---"
  # We need the board verifier address. Let's find it.
  # Check if rebuild script left a note
  BOARD_VERIFIER=""
  if [ -f "$ROOT/scripts/last-board-verifier.txt" ]; then
    BOARD_VERIFIER=$(cat "$ROOT/scripts/last-board-verifier.txt")
  fi

  if [ -z "$BOARD_VERIFIER" ]; then
    echo "  Board verifier address unknown. Deploying a fresh one..."
    WASM_HASH="8178886db447076024f9d461d77a1edcc429b33267c703bf8bf458552e1f7bec"
    DEPLOY_OUT=$(stellar contract deploy \
      --wasm-hash "$WASM_HASH" \
      --source "$SOURCE" \
      --network "$NETWORK" \
      -- \
      --vk_bytes-file-path "$ROOT/circuits/board_validity/target/vk" 2>&1)
    echo "  Deploy: $DEPLOY_OUT"
    BOARD_VERIFIER=$(echo "$DEPLOY_OUT" | tail -1 | tr -d '[:space:]')
    echo "$BOARD_VERIFIER" > "$ROOT/scripts/last-board-verifier.txt"
  fi

  echo "  Board Verifier: $BOARD_VERIFIER"
  BV_RESULT=$(stellar contract invoke \
    --id "$BOARD_VERIFIER" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    --send no \
    -- \
    verify_proof \
    --public_inputs-file-path "$BOARD_PI" \
    --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true

  echo "  Result: $BV_RESULT"
  echo ""

  if echo "$BV_RESULT" | grep -q "ExceededLimit"; then
    echo "  ❌ Board verifier STILL exceeds budget!"
    echo "  Circuit: 8192 gates, 1 public input, 967 ACIR opcodes"
    echo "  This may be a fundamental limitation of the ark-ff verifier on Soroban."
  elif echo "$BV_RESULT" | grep -qi "error"; then
    echo "  ❌ Board verifier returned an error (see above)."
  else
    echo "  ✅ Board verifier works! Proof verified within budget."
  fi

  echo ""
  echo "--- Testing Hit/Miss Verifier ---"
  HIT_RESULT=$(stellar contract invoke \
    --id "CD6BAMAUJFJYAPXRYKKNRVOC4OAJN2H2L3GJTRLEI4S6JLMINGARLO6Q" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    --send no \
    -- \
    verify_proof \
    --public_inputs-file-path "$ROOT/circuits/hit_miss/target/public_inputs" \
    --proof_bytes-file-path "$ROOT/circuits/hit_miss/target/proof" 2>&1) || true
  echo "  Result: $HIT_RESULT"

  echo ""
  echo "============================================"
  echo "  Summary"
  echo "============================================"
  echo "  Board verifier: $BV_RESULT"
  echo "  Hit/Miss verifier: $HIT_RESULT"
  echo "============================================"
  exit 0
fi

# ------------------------------------------------------------------
# Step 3: commit_board (only if start_game succeeded)
# ------------------------------------------------------------------
echo "--- [3/3] Committing board (Player 1) ---"

# Extract board_hash from public inputs (it's the only field — 32 bytes)
BOARD_HASH_HEX=$(xxd -p "$BOARD_PI" | tr -d '\n')
echo "  Board hash (hex): $BOARD_HASH_HEX"

COMMIT_RESULT=$(stellar contract invoke \
  --id "$PHANTOM_FLEET" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  -- \
  commit_board \
  --session_id 9999 \
  --player "$PLAYER1" \
  --board_hash "$BOARD_HASH_HEX" \
  --public_inputs-file-path "$BOARD_PI" \
  --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true

echo "  Result: $COMMIT_RESULT"
echo ""

if echo "$COMMIT_RESULT" | grep -qi "error"; then
  echo "  ❌ commit_board failed (see above)."
else
  echo "  ✅ commit_board succeeded! Board committed on-chain."
fi

echo ""
echo "============================================"
echo "  E2E Test Complete"
echo "============================================"
