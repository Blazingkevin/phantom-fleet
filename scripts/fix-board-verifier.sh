#!/usr/bin/env bash
# fix-board-verifier.sh — Deploy board verifier correctly and test it
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

SOURCE="deployer"
NETWORK="testnet"
WASM_HASH="8178886db447076024f9d461d77a1edcc429b33267c703bf8bf458552e1f7bec"
VK_FILE="$ROOT/circuits/board_validity/target/vk"
BOARD_PI="$ROOT/circuits/board_validity/target/public_inputs"
BOARD_PROOF="$ROOT/circuits/board_validity/target/proof"

echo "============================================"
echo "  Fix Board Verifier Deploy"
echo "============================================"
echo ""
echo "  VK file: $VK_FILE ($(wc -c < "$VK_FILE" | tr -d ' ') bytes)"
echo "  Proof:   $BOARD_PROOF ($(wc -c < "$BOARD_PROOF" | tr -d ' ') bytes)"
echo "  PI:      $BOARD_PI ($(wc -c < "$BOARD_PI" | tr -d ' ') bytes)"
echo ""

# Step 1: Deploy with --vk_bytes as hex instead of file path
echo "--- [1/3] Deploying board verifier ---"
VK_HEX=$(xxd -p "$VK_FILE" | tr -d '\n')
echo "  VK hex length: ${#VK_HEX} chars ($(( ${#VK_HEX} / 2 )) bytes)"

DEPLOY_OUT=$(stellar contract deploy \
  --wasm-hash "$WASM_HASH" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  -- \
  --vk_bytes "$VK_HEX" 2>&1)

echo "  Deploy output:"
echo "  $DEPLOY_OUT"
NEW_BOARD_VERIFIER=$(echo "$DEPLOY_OUT" | grep -E '^C[A-Z0-9]{55}$' | tail -1 | tr -d '[:space:]')

if [ -z "$NEW_BOARD_VERIFIER" ]; then
  echo "  Trying to extract address differently..."
  NEW_BOARD_VERIFIER=$(echo "$DEPLOY_OUT" | tail -1 | tr -d '[:space:]')
fi

echo ""
echo "  New Board Verifier: $NEW_BOARD_VERIFIER"
echo "$NEW_BOARD_VERIFIER" > "$ROOT/scripts/last-board-verifier.txt"
echo ""

# Step 2: Test it
echo "--- [2/3] Testing board verifier ---"
PI_HEX=$(xxd -p "$BOARD_PI" | tr -d '\n')
PROOF_HEX=$(xxd -p "$BOARD_PROOF" | tr -d '\n')

echo "  PI hex: ${PI_HEX:0:64}..."
echo "  Proof hex length: ${#PROOF_HEX} chars"

TEST_RESULT=$(stellar contract invoke \
  --id "$NEW_BOARD_VERIFIER" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  --send no \
  -- \
  verify_proof \
  --public_inputs "$PI_HEX" \
  --proof_bytes "$PROOF_HEX" 2>&1) || true

echo "  Result: $TEST_RESULT"
echo ""

if echo "$TEST_RESULT" | grep -q "ExceededLimit"; then
  echo "  ❌ Budget exceeded. The simplified circuit (8192 gates) still too big."
  echo ""
  echo "  For reference, hit_miss verifier (also 8192 gates) works."
  echo "  This suggests the issue may be in the constructor VK or proof format."
  echo ""
  echo "  Let's also try with file paths..."
  TEST_RESULT2=$(stellar contract invoke \
    --id "$NEW_BOARD_VERIFIER" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    --send no \
    -- \
    verify_proof \
    --public_inputs-file-path "$BOARD_PI" \
    --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true
  echo "  Result (file paths): $TEST_RESULT2"
  echo ""
elif echo "$TEST_RESULT" | grep -q "MissingValue"; then
  echo "  ❌ Storage MissingValue — constructor didn't store VK properly."
  echo "  Trying deploy with file path..."
  echo ""
  DEPLOY_OUT2=$(stellar contract deploy \
    --wasm-hash "$WASM_HASH" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    -- \
    --vk_bytes-file-path "$VK_FILE" 2>&1)
  echo "  Deploy2 output: $DEPLOY_OUT2"
  NEW_BOARD_VERIFIER2=$(echo "$DEPLOY_OUT2" | tail -1 | tr -d '[:space:]')
  echo "  Verifier2: $NEW_BOARD_VERIFIER2"
  echo ""

  TEST_RESULT3=$(stellar contract invoke \
    --id "$NEW_BOARD_VERIFIER2" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    --send no \
    -- \
    verify_proof \
    --public_inputs-file-path "$BOARD_PI" \
    --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true
  echo "  Result2: $TEST_RESULT3"
  NEW_BOARD_VERIFIER="$NEW_BOARD_VERIFIER2"
  echo "$NEW_BOARD_VERIFIER" > "$ROOT/scripts/last-board-verifier.txt"
elif echo "$TEST_RESULT" | grep -qi "error"; then
  echo "  ❌ Error (see above)."
else
  echo "  ✅ Board verifier works within budget!"
fi

echo ""

# Step 3: If verifier works, redeploy phantom-fleet
if echo "$TEST_RESULT" | grep -q "null\|^$" && ! echo "$TEST_RESULT" | grep -qi "error"; then
  echo "--- [3/3] Redeploying phantom-fleet ---"
  SHOT_VERIFIER="CD6BAMAUJFJYAPXRYKKNRVOC4OAJN2H2L3GJTRLEI4S6JLMINGARLO6Q"
  SONAR_VERIFIER="CAWF42JPO25IAXRSI7DB3TRG63DZR35SRT3CONCTZXHV37T266WS5J6V"
  GAME_HUB="CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG"
  ADMIN="GD5SYONO5LA2NBEH3ZI5ETPBLFRJYOYZ42VJC7WXUANIKY4W2OOZ6MDO"

  echo "  Building phantom-fleet WASM..."
  cd "$ROOT"
  stellar contract build 2>&1 | tail -3

  PHANTOM_WASM=$(find "$ROOT/target/wasm32-unknown-unknown/release" -name "phantom_fleet.wasm" 2>/dev/null | head -1)
  if [ -z "$PHANTOM_WASM" ]; then
    PHANTOM_WASM=$(find "$ROOT/target" -name "phantom_fleet.wasm" 2>/dev/null | head -1)
  fi
  echo "  WASM: $PHANTOM_WASM"

  DEPLOY_PF=$(stellar contract deploy \
    --wasm "$PHANTOM_WASM" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    -- \
    --admin "$ADMIN" \
    --game_hub "$GAME_HUB" \
    --verifier_board "$NEW_BOARD_VERIFIER" \
    --verifier_shot "$SHOT_VERIFIER" \
    --verifier_sonar "$SONAR_VERIFIER" 2>&1)
  echo "  Deploy: $DEPLOY_PF"
  NEW_PF=$(echo "$DEPLOY_PF" | tail -1 | tr -d '[:space:]')
  echo "  New Phantom Fleet: $NEW_PF"

  # Update .env
  sed -i '' "s|VITE_PHANTOM_FLEET_CONTRACT=.*|VITE_PHANTOM_FLEET_CONTRACT=$NEW_PF|" "$ROOT/frontend/.env"
  echo "  Updated frontend/.env"
else
  echo "  Skipping phantom-fleet redeploy (verifier not working)."
fi

echo ""
echo "============================================"
echo "  Done"
echo "============================================"
