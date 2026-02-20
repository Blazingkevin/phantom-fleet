#!/bin/bash
# Build all Noir circuits and generate VKs
# Requires: nargo 1.0.0-beta.9, bb v0.87.0

set -e

NARGO="${HOME}/.nargo/bin/nargo"
BB="${HOME}/.bb/bb"
CIRCUITS_DIR="$(cd "$(dirname "$0")/../circuits" && pwd)"
FRONTEND_PUBLIC="$(cd "$(dirname "$0")/../frontend" && pwd)/public/circuits"

mkdir -p "$FRONTEND_PUBLIC"

for circuit in hit_miss board_validity sonar_scan; do
  echo "=== Building $circuit ==="
  cd "$CIRCUITS_DIR/$circuit"
  
  echo "  Compiling with nargo..."
  $NARGO compile
  
  echo "  Running tests..."
  $NARGO test
  
  echo "  Generating verification key..."
  $BB write_vk \
    -b "target/${circuit}.json" \
    -o target \
    --scheme ultra_honk \
    --oracle_hash keccak \
    --output_format bytes_and_fields
  
  echo "  Generating test proof..."
  $NARGO execute
  $BB prove \
    -b "target/${circuit}.json" \
    -w "target/${circuit}.gz" \
    -o target \
    --scheme ultra_honk \
    --oracle_hash keccak \
    --output_format bytes_and_fields
  
  echo "  Verifying proof..."
  $BB verify \
    -k target/vk \
    -p target/proof \
    --scheme ultra_honk \
    --oracle_hash keccak
  
  echo "  Copying artifacts to frontend..."
  cp "target/${circuit}.json" "$FRONTEND_PUBLIC/"
  cp "target/vk" "$FRONTEND_PUBLIC/${circuit}_vk"
  cp "target/vk_fields.json" "$FRONTEND_PUBLIC/${circuit}_vk_fields.json"
  
  echo "  $circuit done"
  echo ""
done

echo "=== All circuits built successfully ==="
