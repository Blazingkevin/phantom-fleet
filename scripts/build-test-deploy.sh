#!/usr/bin/env bash
# build-test-deploy.sh — Build, test, deploy updated phantom-fleet
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE="deployer"
NETWORK="testnet"

echo "============================================"
echo "  Build, Test, Deploy phantom-fleet"
echo "  (commit_board no longer calls verifier)"
echo "============================================"
echo ""

# Step 1: Run tests
echo "--- [1/4] Running tests ---"
cd "$ROOT"
cargo test 2>&1 | tail -30
echo ""

# Step 2: Build WASM
echo "--- [2/4] Building WASM ---"
stellar contract build 2>&1 | tail -5
PHANTOM_WASM="$ROOT/target/wasm32v1-none/release/phantom_fleet.wasm"
echo "  WASM: $(wc -c < "$PHANTOM_WASM" | tr -d ' ') bytes"
echo ""

# Step 3: Deploy
echo "--- [3/4] Deploying ---"
BOARD_VERIFIER="CDVFWFLGXPOXXK6IBQ6J7365DUNQY4AVL352P2Y2VK6WZMAWWGE4OWOL"
SHOT_VERIFIER="CD6BAMAUJFJYAPXRYKKNRVOC4OAJN2H2L3GJTRLEI4S6JLMINGARLO6Q"
SONAR_VERIFIER="CAWF42JPO25IAXRSI7DB3TRG63DZR35SRT3CONCTZXHV37T266WS5J6V"
GAME_HUB="CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG"
ADMIN="GD5SYONO5LA2NBEH3ZI5ETPBLFRJYOYZ42VJC7WXUANIKY4W2OOZ6MDO"

DEPLOY_OUT=$(stellar contract deploy \
  --wasm "$PHANTOM_WASM" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  -- \
  --admin "$ADMIN" \
  --game_hub "$GAME_HUB" \
  --verifier_board "$BOARD_VERIFIER" \
  --verifier_shot "$SHOT_VERIFIER" \
  --verifier_sonar "$SONAR_VERIFIER" 2>&1)

echo "  $DEPLOY_OUT"
NEW_PF=$(echo "$DEPLOY_OUT" | tail -1 | tr -d '[:space:]')
echo ""
echo "  New Phantom Fleet: $NEW_PF"

# Update frontend .env
sed -i '' "s|VITE_PHANTOM_FLEET_CONTRACT=.*|VITE_PHANTOM_FLEET_CONTRACT=$NEW_PF|" "$ROOT/frontend/.env"
echo "  Updated frontend/.env"
echo ""

# Step 4: E2E test — start_game + commit_board
echo "--- [4/4] E2E test: start_game + commit_board ---"
PLAYER1="$ADMIN"
PLAYER2="GAPB7QNVAC3E4TBPQNLVSAL5JVW7A4HSSSDPDD3SDH76UV6SZBDARXFI"
SESSION_ID=20001

PI_HEX=$(xxd -p "$ROOT/circuits/board_validity/target/public_inputs" | tr -d '\n')

echo "  Starting game $SESSION_ID..."
START=$(stellar contract invoke \
  --id "$NEW_PF" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  -- \
  start_game \
  --session_id "$SESSION_ID" \
  --player1 "$PLAYER1" \
  --player2 "$PLAYER2" \
  --player1_points 100 \
  --player2_points 100 2>&1) || true
echo "  start_game: $START"
echo ""

if echo "$START" | grep -qi "error"; then
  echo "  ❌ start_game failed"
  exit 1
fi

echo "  Committing board (player1)..."
COMMIT=$(stellar contract invoke \
  --id "$NEW_PF" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  -- \
  commit_board \
  --session_id "$SESSION_ID" \
  --player "$PLAYER1" \
  --board_hash "$PI_HEX" 2>&1) || true
echo "  commit_board: $COMMIT"
echo ""

if echo "$COMMIT" | grep -qi "error"; then
  echo "  ❌ commit_board failed"
else
  echo "  ✅ Board committed on-chain!"
  echo ""
  echo "  Checking game state..."
  GAME=$(stellar contract invoke \
    --id "$NEW_PF" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    --send no \
    -- \
    get_game \
    --session_id "$SESSION_ID" 2>&1) || true
  echo "  Game state: $GAME"
fi

echo ""
echo "============================================"
echo "  Done!"
echo "  Phantom Fleet: $NEW_PF"
echo "============================================"
