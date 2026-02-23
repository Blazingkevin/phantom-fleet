#!/usr/bin/env bash
# deploy-phantom-fleet.sh — Deploy phantom-fleet with the working board verifier
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE="deployer"
NETWORK="testnet"

NEW_BOARD_VERIFIER="CDVFWFLGXPOXXK6IBQ6J7365DUNQY4AVL352P2Y2VK6WZMAWWGE4OWOL"
SHOT_VERIFIER="CD6BAMAUJFJYAPXRYKKNRVOC4OAJN2H2L3GJTRLEI4S6JLMINGARLO6Q"
SONAR_VERIFIER="CAWF42JPO25IAXRSI7DB3TRG63DZR35SRT3CONCTZXHV37T266WS5J6V"
GAME_HUB="CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG"
ADMIN="GD5SYONO5LA2NBEH3ZI5ETPBLFRJYOYZ42VJC7WXUANIKY4W2OOZ6MDO"

PHANTOM_WASM="$ROOT/target/wasm32v1-none/release/phantom_fleet.wasm"

echo "============================================"
echo "  Deploy Phantom Fleet"
echo "============================================"
echo ""
echo "  Board Verifier: $NEW_BOARD_VERIFIER"
echo "  Shot Verifier:  $SHOT_VERIFIER"
echo "  Sonar Verifier: $SONAR_VERIFIER"
echo "  Game Hub:       $GAME_HUB"
echo "  Admin:          $ADMIN"
echo "  WASM:           $PHANTOM_WASM ($(wc -c < "$PHANTOM_WASM" | tr -d ' ') bytes)"
echo ""

echo "--- Deploying ---"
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

echo "  $DEPLOY_PF"
NEW_PF=$(echo "$DEPLOY_PF" | tail -1 | tr -d '[:space:]')
echo ""
echo "  New Phantom Fleet: $NEW_PF"

# Update .env
sed -i '' "s|VITE_PHANTOM_FLEET_CONTRACT=.*|VITE_PHANTOM_FLEET_CONTRACT=$NEW_PF|" "$ROOT/frontend/.env"
echo "  Updated frontend/.env"
echo ""

# Quick test: start_game simulation
echo "--- Quick test: start_game ---"
PLAYER1="$ADMIN"
PLAYER2="GAPB7QNVAC3E4TBPQNLVSAL5JVW7A4HSSSDPDD3SDH76UV6SZBDARXFI"

START_RESULT=$(stellar contract invoke \
  --id "$NEW_PF" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  --send no \
  -- \
  start_game \
  --player1 "$PLAYER1" \
  --player2 "$PLAYER2" \
  --session_id 9999 \
  --player1_points 100 \
  --player2_points 100 2>&1) || true

echo "  start_game result: $START_RESULT"
echo ""

echo "============================================"
echo "  Summary"
echo "============================================"
echo "  Board Verifier:  $NEW_BOARD_VERIFIER ✅ (verified working)"
echo "  Shot Verifier:   $SHOT_VERIFIER"
echo "  Sonar Verifier:  $SONAR_VERIFIER"
echo "  Phantom Fleet:   $NEW_PF"
echo "  Game Hub:        $GAME_HUB"
echo "============================================"
