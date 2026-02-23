#!/usr/bin/env bash
# rebuild-and-redeploy.sh
# Rebuilds board_validity circuit (ships now private → 1 public input),
# regenerates VK + proof, redeploys verifier, and updates phantom-fleet.
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SOURCE="deployer"
NETWORK="testnet"

echo "============================================"
echo "  Rebuild & Redeploy — board_validity fix"
echo "============================================"
echo ""

# ------------------------------------------------------------------
# 1) Rebuild the board_validity circuit
# ------------------------------------------------------------------
echo "--- [1/7] Compiling board_validity circuit ---"
cd "$ROOT/circuits/board_validity"

# Clean old artifacts
rm -rf target/proof target/public_inputs target/vk target/vk_fields.json \
       target/proof_fields.json target/public_inputs_fields.json

nargo execute
echo "  Witness generated."

ACIR="target/board_validity.json"
WIT="target/board_validity.gz"

echo ""
echo "--- [2/7] Generating VK ---"
bb write_vk \
  --scheme ultra_honk \
  --oracle_hash keccak \
  --bytecode_path "$ACIR" \
  --output_format bytes_and_fields \
  --output_path target

# bb may create subdirectories; flatten
if [ -d target/vk ] && [ -f target/vk/vk ]; then
  mv target/vk/vk target/vk.tmp
  rmdir target/vk
  mv target/vk.tmp target/vk
fi
if [ -d target/vk_fields.json ] && [ -f target/vk_fields.json/vk_fields.json ]; then
  mv target/vk_fields.json/vk_fields.json target/vk_fields.json.tmp
  rmdir target/vk_fields.json
  mv target/vk_fields.json.tmp target/vk_fields.json
fi

echo "  VK generated: $(wc -c < target/vk | tr -d ' ') bytes"

echo ""
echo "--- [3/7] Generating proof ---"
bb prove \
  --scheme ultra_honk \
  --oracle_hash keccak \
  --bytecode_path "$ACIR" \
  --witness_path "$WIT" \
  --output_format bytes_and_fields \
  --output_path target

# Flatten proof/public_inputs if in subdirs
for name in proof public_inputs proof_fields.json public_inputs_fields.json; do
  if [ -d "target/$name" ] && [ -f "target/$name/$name" ]; then
    mv "target/$name/$name" "target/${name}.tmp"
    rmdir "target/$name"
    mv "target/${name}.tmp" "target/$name"
  fi
done

echo "  Proof:          $(wc -c < target/proof | tr -d ' ') bytes ($(( $(wc -c < target/proof | tr -d ' ') / 32 )) fields)"
echo "  Public inputs:  $(wc -c < target/public_inputs | tr -d ' ') bytes ($(( $(wc -c < target/public_inputs | tr -d ' ') / 32 )) fields)"

PI_FIELDS=$(( $(wc -c < target/public_inputs | tr -d ' ') / 32 ))
echo ""
if [ "$PI_FIELDS" -eq 1 ]; then
  echo "  ✅ Public inputs reduced to 1 field (board_hash only). This should fit in budget!"
else
  echo "  ⚠️  Expected 1 public input field, got $PI_FIELDS"
fi

echo ""

# ------------------------------------------------------------------
# 2) Copy updated circuit JSON + VK fields to frontend
# ------------------------------------------------------------------
echo "--- [4/7] Copying updated artifacts to frontend ---"
cp "$ROOT/circuits/board_validity/target/board_validity.json" \
   "$ROOT/frontend/public/circuits/board_validity.json"

if [ -f "$ROOT/circuits/board_validity/target/vk_fields.json" ]; then
  cp "$ROOT/circuits/board_validity/target/vk_fields.json" \
     "$ROOT/frontend/public/circuits/board_validity_vk_fields.json"
fi
echo "  Done."
echo ""

# ------------------------------------------------------------------
# 3) Deploy new board verifier with updated VK
# ------------------------------------------------------------------
echo "--- [5/7] Deploying new board verifier contract ---"

# We need the verifier WASM. Check if we have it cached.
VERIFIER_WASM="$ROOT/target/ultrahonk_soroban_contract.wasm"
if [ ! -f "$VERIFIER_WASM" ]; then
  echo "  Verifier WASM not found at $VERIFIER_WASM"
  echo "  Looking for it in other locations..."
  VERIFIER_WASM=$(find "$ROOT/target" -name "ultrahonk_soroban_contract.wasm" -type f 2>/dev/null | head -1)
  if [ -z "$VERIFIER_WASM" ]; then
    echo "  ❌ Cannot find verifier WASM. Will use the existing WASM hash."
    echo "  Using previously installed WASM hash to deploy a new instance."
    
    WASM_HASH="8178886db447076024f9d461d77a1edcc429b33267c703bf8bf458552e1f7bec"
    echo "  WASM hash: $WASM_HASH"
    
    DEPLOY_OUT=$(stellar contract deploy \
      --wasm-hash "$WASM_HASH" \
      --source "$SOURCE" \
      --network "$NETWORK" \
      -- \
      --vk_bytes-file-path "$ROOT/circuits/board_validity/target/vk" 2>&1)
    
    echo "  Deploy output: $DEPLOY_OUT"
    NEW_BOARD_VERIFIER=$(echo "$DEPLOY_OUT" | tail -1 | tr -d '[:space:]')
  else
    echo "  Found WASM: $VERIFIER_WASM"
    DEPLOY_OUT=$(stellar contract deploy \
      --wasm "$VERIFIER_WASM" \
      --source "$SOURCE" \
      --network "$NETWORK" \
      -- \
      --vk_bytes-file-path "$ROOT/circuits/board_validity/target/vk" 2>&1)
    
    echo "  Deploy output: $DEPLOY_OUT"
    NEW_BOARD_VERIFIER=$(echo "$DEPLOY_OUT" | tail -1 | tr -d '[:space:]')
  fi
else
  DEPLOY_OUT=$(stellar contract deploy \
    --wasm "$VERIFIER_WASM" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    -- \
    --vk_bytes-file-path "$ROOT/circuits/board_validity/target/vk" 2>&1)
  
  echo "  Deploy output: $DEPLOY_OUT"
  NEW_BOARD_VERIFIER=$(echo "$DEPLOY_OUT" | tail -1 | tr -d '[:space:]')
fi

echo ""
echo "  🆕 New Board Verifier: $NEW_BOARD_VERIFIER"
echo ""

# ------------------------------------------------------------------
# 4) Test the new verifier
# ------------------------------------------------------------------
echo "--- [6/7] Testing new board verifier ---"
TEST_RESULT=$(stellar contract invoke \
  --id "$NEW_BOARD_VERIFIER" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  --send no \
  -- \
  verify_proof \
  --public_inputs-file-path "$ROOT/circuits/board_validity/target/public_inputs" \
  --proof_bytes-file-path "$ROOT/circuits/board_validity/target/proof" 2>&1) || true

echo "  Result: $TEST_RESULT"
echo ""

if echo "$TEST_RESULT" | grep -q "ExceededLimit"; then
  echo "  ❌ Still exceeding budget. The verifier needs more optimization."
  echo "  Aborting — will not update phantom-fleet."
  exit 1
elif echo "$TEST_RESULT" | grep -q "Error"; then
  echo "  ❌ Verification error (see above). Aborting."
  exit 1
else
  echo "  ✅ Board verifier works within budget!"
fi

echo ""

# ------------------------------------------------------------------
# 5) Redeploy phantom-fleet with new board verifier address
# ------------------------------------------------------------------
echo "--- [7/7] Redeploying phantom-fleet contract ---"

OLD_PHANTOM_FLEET="CA7WGWSHRNQRTHG2RLJLND36E4WTLHQLOMSY4CGTNGUUATI42XS7Z3QB"
SHOT_VERIFIER="CD6BAMAUJFJYAPXRYKKNRVOC4OAJN2H2L3GJTRLEI4S6JLMINGARLO6Q"
SONAR_VERIFIER="CAWF42JPO25IAXRSI7DB3TRG63DZR35SRT3CONCTZXHV37T266WS5J6V"
GAME_HUB="CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG"
ADMIN="GD5SYONO5LA2NBEH3ZI5ETPBLFRJYOYZ42VJC7WXUANIKY4W2OOZ6MDO"

# Build phantom-fleet WASM
echo "  Building phantom-fleet WASM..."
cd "$ROOT"
stellar contract build 2>&1 | tail -5
echo "  Build done."

PHANTOM_WASM=$(find "$ROOT/target/wasm32-unknown-unknown/release" -name "phantom_fleet.wasm" -type f 2>/dev/null | head -1)
if [ -z "$PHANTOM_WASM" ]; then
  PHANTOM_WASM=$(find "$ROOT/target" -name "phantom_fleet.wasm" -type f 2>/dev/null | head -1)
fi

if [ -z "$PHANTOM_WASM" ]; then
  echo "  ❌ Cannot find phantom_fleet.wasm. Aborting."
  exit 1
fi
echo "  WASM: $PHANTOM_WASM ($(wc -c < "$PHANTOM_WASM" | tr -d ' ') bytes)"

echo "  Deploying new phantom-fleet..."
DEPLOY_PF_OUT=$(stellar contract deploy \
  --wasm "$PHANTOM_WASM" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  -- \
  --admin "$ADMIN" \
  --game_hub "$GAME_HUB" \
  --verifier_board "$NEW_BOARD_VERIFIER" \
  --verifier_shot "$SHOT_VERIFIER" \
  --verifier_sonar "$SONAR_VERIFIER" 2>&1)

echo "  Deploy output: $DEPLOY_PF_OUT"
NEW_PHANTOM_FLEET=$(echo "$DEPLOY_PF_OUT" | tail -1 | tr -d '[:space:]')
echo ""
echo "  🆕 New Phantom Fleet: $NEW_PHANTOM_FLEET"

# Update frontend .env
ENV_FILE="$ROOT/frontend/.env"
if [ -f "$ENV_FILE" ]; then
  sed -i '' "s|VITE_PHANTOM_FLEET_CONTRACT=.*|VITE_PHANTOM_FLEET_CONTRACT=$NEW_PHANTOM_FLEET|" "$ENV_FILE"
  echo "  Updated frontend/.env with new contract ID"
fi

echo ""
echo "============================================"
echo "  Summary"
echo "============================================"
echo "  Old board verifier:  CA4BYFNKPA2IS6YMIOCEODHHFNC6HE4NOVOITWAJH3TLAJWGNVIV4MCI"
echo "  New board verifier:  $NEW_BOARD_VERIFIER"
echo "  Shot verifier:       $SHOT_VERIFIER (unchanged)"
echo "  Sonar verifier:      $SONAR_VERIFIER (unchanged)"
echo "  Old phantom-fleet:   $OLD_PHANTOM_FLEET"
echo "  New phantom-fleet:   $NEW_PHANTOM_FLEET"
echo "  Public inputs:       $PI_FIELDS field(s)"
echo "  Game Hub:            $GAME_HUB"
echo ""
echo "  Frontend .env updated automatically."
echo "  Next: cd frontend && npm run dev"
echo "============================================"
