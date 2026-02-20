#!/bin/bash
# Build all Noir circuits and generate VKs
# Requires: nargo 1.0.0-beta.9, bb v0.87.0

set -e

CIRCUITS_DIR="$(cd "$(dirname "$0")/../circuits" && pwd)"
FRONTEND_PUBLIC="$(cd "$(dirname "$0")/../frontend/public/circuits" && pwd)"

mkdir -p "$FRONTEND_PUBLIC"

for circuit in hit_miss board_validity sonar_scan; do
  echo "=== Building $circuit ==="
  cd "$CIRCUITS_DIR/$circuit"
  
  echo "  Compiling with nargo..."
  nargo compile
  
  echo "  Generating verification key..."
  bb write_vk \
    -b "target/${circuit}.json" \
    -o target \
    --scheme ultra_honk \
    --oracle_hash keccak \
    --output_format bytes_and_fields
  
  echo "  Generating test proof..."
  bb prove \
    -b "target/${circuit}.json" \
    -w "target/${circuit}.gz" \
    --scheme ultra_honk \
    --oracle_hash keccak \
    -o target/proof
  
  echo "  Verifying proof..."
  bb verify \
    -k target/vk \
    -p target/proof \
    --scheme ultra_honk \
    --oracle_hash keccak
  
  echo "  Copying circuit artifact to frontend..."
  cp "target/${circuit}.json" "$FRONTEND_PUBLIC/"
  
  echo "  ✅ $circuit done"
  echo ""
done

echo "=== All circuits built successfully ==="
