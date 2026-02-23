#!/usr/bin/env bash
# test-commit-board-files.sh — Test commit_board using file-path args
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

PHANTOM_FLEET="CBNFUIACFNV6P747MTITRBKR2CUREIPBELQRTLZCFQQF3D7ZXTJWHQVB"
SOURCE="deployer"
NETWORK="testnet"
PLAYER1="GD5SYONO5LA2NBEH3ZI5ETPBLFRJYOYZ42VJC7WXUANIKY4W2OOZ6MDO"
SESSION_ID=10001

BOARD_PI="$ROOT/circuits/board_validity/target/public_inputs"
BOARD_PROOF="$ROOT/circuits/board_validity/target/proof"
PI_HEX=$(xxd -p "$BOARD_PI" | tr -d '\n')

echo "Testing commit_board with file-path args..."
echo "  PI hex: $PI_HEX"
echo "  PI file: $(wc -c < "$BOARD_PI" | tr -d ' ') bytes"
echo "  Proof file: $(wc -c < "$BOARD_PROOF" | tr -d ' ') bytes"
echo ""

# First, let's just test the verifier directly one more time
echo "--- Direct verifier test ---"
DIRECT=$(stellar contract invoke \
  --id "CDVFWFLGXPOXXK6IBQ6J7365DUNQY4AVL352P2Y2VK6WZMAWWGE4OWOL" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  --send no \
  -- \
  verify_proof \
  --public_inputs "$PI_HEX" \
  --proof_bytes "$(xxd -p "$BOARD_PROOF" | tr -d '\n')" 2>&1) || true
echo "  Direct verifier: $DIRECT"
echo ""

# Now try commit_board using file paths for large args
echo "--- commit_board with file paths ---"

# Create JSON files for the Bytes args
echo "\"$PI_HEX\"" > /tmp/pi_hex.json
echo "\"$(xxd -p "$BOARD_PROOF" | tr -d '\n')\"" > /tmp/proof_hex.json
echo "\"$PI_HEX\"" > /tmp/board_hash_hex.json

echo "  Created temp JSON files"
echo "  Trying simulation..."

RESULT=$(stellar contract invoke \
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
  --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true

echo "  Result: $RESULT"
echo ""

if echo "$RESULT" | grep -q "ExceededLimit"; then
  echo "  Still exceeding. Let's check: is the issue that commit_board"
  echo "  is a cross-contract call to the verifier, which doubles budget?"
  echo ""
  echo "  Checking what the actual limit is..."
  echo ""

  # Let's also try with --instructions to get the resource footprint
  RESULT2=$(stellar contract invoke \
    --id "$PHANTOM_FLEET" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    --send no \
    --instructions 100000000 \
    -- \
    commit_board \
    --session_id "$SESSION_ID" \
    --player "$PLAYER1" \
    --board_hash "$PI_HEX" \
    --public_inputs "$PI_HEX" \
    --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true
  echo "  100M instructions: $RESULT2"
fi

echo ""
echo "Done."
