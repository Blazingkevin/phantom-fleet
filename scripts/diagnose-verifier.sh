#!/usr/bin/env bash
# diagnose-verifier.sh — Test the deployed UltraHonk verifier directly
# Bypasses the phantom-fleet contract to isolate the budget issue.
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

# Contract IDs
BOARD_VERIFIER="CA4BYFNKPA2IS6YMIOCEODHHFNC6HE4NOVOITWAJH3TLAJWGNVIV4MCI"
SHOT_VERIFIER="CD6BAMAUJFJYAPXRYKKNRVOC4OAJN2H2L3GJTRLEI4S6JLMINGARLO6Q"
SONAR_VERIFIER="CAWF42JPO25IAXRSI7DB3TRG63DZR35SRT3CONCTZXHV37T266WS5J6V"
PHANTOM_FLEET="CA7WGWSHRNQRTHG2RLJLND36E4WTLHQLOMSY4CGTNGUUATI42XS7Z3QB"
SOURCE="deployer"
NETWORK="testnet"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

BOARD_PROOF="$ROOT/circuits/board_validity/target/proof"
BOARD_PI="$ROOT/circuits/board_validity/target/public_inputs"
HIT_PROOF="$ROOT/circuits/hit_miss/target/proof"
HIT_PI="$ROOT/circuits/hit_miss/target/public_inputs"
SONAR_PROOF="$ROOT/circuits/sonar_scan/target/proof"
SONAR_PI="$ROOT/circuits/sonar_scan/target/public_inputs"

echo "============================================"
echo "  Phantom Fleet — Verifier Diagnostics"
echo "============================================"
echo ""

# 1) Check stellar CLI
echo "--- [1] Stellar CLI version ---"
stellar --version || { echo "stellar CLI not found!"; exit 1; }
echo ""

# 2) Check proof artifact sizes
echo "--- [2] Proof artifact sizes ---"
for f in "$BOARD_PROOF" "$BOARD_PI" "$HIT_PROOF" "$HIT_PI" "$SONAR_PROOF" "$SONAR_PI"; do
  if [ -f "$f" ]; then
    sz=$(wc -c < "$f" | tr -d ' ')
    fields=$((sz / 32))
    echo "  $(basename "$(dirname "$(dirname "$f")")")/$(basename "$f"): ${sz} bytes (${fields} fields)"
  else
    echo "  MISSING: $f"
  fi
done
echo ""

# 3) Check deployer identity
echo "--- [3] Deployer identity ---"
DEPLOYER_ADDR=$(stellar keys address "$SOURCE" 2>/dev/null || echo "NOT FOUND")
echo "  $SOURCE => $DEPLOYER_ADDR"
echo ""

# 4) Test board verifier directly (simulation only, no send)
echo "--- [4] Testing Board Verifier directly ---"
echo "  Contract: $BOARD_VERIFIER"
echo "  Proof: $(wc -c < "$BOARD_PROOF" | tr -d ' ') bytes"
echo "  PublicInputs: $(wc -c < "$BOARD_PI" | tr -d ' ') bytes"
echo ""
echo "  Running: stellar contract invoke --send no ..."
echo ""

RESULT_BOARD=$(stellar contract invoke \
  --id "$BOARD_VERIFIER" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  --send no \
  -- \
  verify_proof \
  --public_inputs-file-path "$BOARD_PI" \
  --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true

echo "  Result: $RESULT_BOARD"
echo ""

# Check for budget error
if echo "$RESULT_BOARD" | grep -q "ExceededLimit"; then
  echo "  ⚠️  BUDGET EXCEEDED — verifier uses more CPU than testnet allows."
  echo ""
  echo "  Trying with --instructions flag to see if we can bump the limit..."
  echo ""

  # Try with explicit high instruction count
  RESULT_BOARD2=$(stellar contract invoke \
    --id "$BOARD_VERIFIER" \
    --source "$SOURCE" \
    --network "$NETWORK" \
    --send no \
    --instructions 400000000 \
    -- \
    verify_proof \
    --public_inputs-file-path "$BOARD_PI" \
    --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true

  echo "  Result (400M instructions): $RESULT_BOARD2"
  echo ""

  if echo "$RESULT_BOARD2" | grep -q "ExceededLimit"; then
    echo "  Still failing. Trying 1B instructions..."
    RESULT_BOARD3=$(stellar contract invoke \
      --id "$BOARD_VERIFIER" \
      --source "$SOURCE" \
      --network "$NETWORK" \
      --send no \
      --instructions 1000000000 \
      -- \
      verify_proof \
      --public_inputs-file-path "$BOARD_PI" \
      --proof_bytes-file-path "$BOARD_PROOF" 2>&1) || true

    echo "  Result (1B instructions): $RESULT_BOARD3"
    echo ""
  fi
elif echo "$RESULT_BOARD" | grep -q "Error(Contract, #2)"; then
  echo "  ⚠️  Error #2 = ProofParseError — proof size mismatch!"
  echo "  The verifier expects PROOF_BYTES != $(wc -c < "$BOARD_PROOF" | tr -d ' ')"
  echo "  This means the verifier was built for a different bb version."
  echo ""
elif echo "$RESULT_BOARD" | grep -q "Error(Contract, #3)"; then
  echo "  ⚠️  Error #3 = VerificationFailed — proof verified but rejected."
  echo "  The proof is the right size but doesn't verify against the stored VK."
  echo ""
else
  echo "  ✅ Verification succeeded (or unexpected result — see above)."
fi

# 5) Quick test: hit_miss verifier
echo "--- [5] Testing Hit/Miss Verifier directly ---"
RESULT_HIT=$(stellar contract invoke \
  --id "$SHOT_VERIFIER" \
  --source "$SOURCE" \
  --network "$NETWORK" \
  --send no \
  -- \
  verify_proof \
  --public_inputs-file-path "$HIT_PI" \
  --proof_bytes-file-path "$HIT_PROOF" 2>&1) || true

echo "  Result: $RESULT_HIT"
echo ""

# 6) Check network config for budget limits
echo "--- [6] Network info ---"
echo "  RPC: https://soroban-testnet.stellar.org"

LEDGER_INFO=$(curl -s -X POST https://soroban-testnet.stellar.org \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"getNetwork"}' 2>/dev/null) || true
echo "  Network: $(echo "$LEDGER_INFO" | grep -o '"passphrase":"[^"]*"' | head -1)"
echo "  Protocol: $(echo "$LEDGER_INFO" | grep -o '"protocolVersion":[0-9]*' | head -1)"
echo ""

# 7) Get ledger entries for CPU limit config
echo "--- [7] Querying ledger for CPU instruction limits ---"
# ConfigSettingContractComputeV0 is configSettingID=0
COMPUTE_CONFIG=$(curl -s -X POST https://soroban-testnet.stellar.org \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc":"2.0","id":2,"method":"getLedgerEntries",
    "params":{"keys":["AAAAAAAAAAYAAAAAAAAAAA=="]}
  }' 2>/dev/null) || true

if [ -n "$COMPUTE_CONFIG" ]; then
  echo "  Raw response (first 500 chars):"
  echo "  $(echo "$COMPUTE_CONFIG" | head -c 500)"
fi
echo ""

echo "============================================"
echo "  Diagnostics complete"
echo "============================================"
