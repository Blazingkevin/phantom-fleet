/**
 * zk.js — Client-side ZK proof generation for Phantom Fleet.
 *
 * Uses @noir-lang/noir_js for witness computation and @aztec/bb.js for
 * UltraHonk proof generation. All proof generation happens in the browser.
 *
 * Circuits:
 *  - hash_helper:     Compute Poseidon2(board || salt) → board_hash
 *  - board_validity:  Prove valid ship placement
 *  - hit_miss:        Prove hit/miss for a shot
 *  - sonar_scan:      Prove ship count in a rectangular region
 */

import { Noir } from "@noir-lang/noir_js";
import { UltraHonkBackend } from "@aztec/bb.js";

// ---------------------------------------------------------------------------
// Circuit Artifact Cache
// ---------------------------------------------------------------------------

const circuitCache = {};

/**
 * Load a compiled Noir circuit JSON from /circuits/<name>.json
 */
async function loadCircuit(name) {
  if (circuitCache[name]) return circuitCache[name];
  const resp = await fetch(`/circuits/${name}.json`);
  if (!resp.ok) throw new Error(`Failed to load circuit: ${name}`);
  const artifact = await resp.json();
  circuitCache[name] = artifact;
  return artifact;
}

// ---------------------------------------------------------------------------
// Backend (bb.js) Cache
// ---------------------------------------------------------------------------

const backendCache = {};

/**
 * Get or create an UltraHonkBackend for a circuit.
 * The wasmPath tells bb.js where to fetch its barretenberg WASM from,
 * avoiding broken dynamic-import resolution in Vite's dev server.
 * The keccak flag is passed at proof-generation time, not construction.
 */
async function getBackend(name) {
  if (backendCache[name]) return backendCache[name];
  const artifact = await loadCircuit(name);
  const backend = new UltraHonkBackend(artifact.bytecode, {
    threads: Math.min(navigator.hardwareConcurrency ?? 2, 8),
    wasmPath: "/barretenberg.wasm.gz",
  });
  backendCache[name] = backend;
  return backend;
}

// ---------------------------------------------------------------------------
// Initialize (preload all circuits)
// ---------------------------------------------------------------------------

let _initPromise = null;

/**
 * Preload all circuit artifacts. Call this early (e.g. on app mount).
 * Safe to call multiple times — will only load once.
 */
export function initCircuits() {
  if (!_initPromise) {
    _initPromise = Promise.all([
      loadCircuit("hash_helper"),
      loadCircuit("board_validity"),
      loadCircuit("hit_miss"),
      loadCircuit("sonar_scan"),
    ]).then(() => {
      console.log("[zk] All circuit artifacts loaded");
    });
  }
  return _initPromise;
}

// ---------------------------------------------------------------------------
// Board Hash (Poseidon2)
// ---------------------------------------------------------------------------

/**
 * Compute the Poseidon2 board hash matching the Noir circuits.
 *
 * Uses the hash_helper circuit to compute the hash via Noir witness execution.
 * This ensures the hash is identical to what the circuits expect.
 *
 * @param {number[]} flatBoard  64-element array of 0/1
 * @param {string|bigint} salt  Salt as bigint or hex string
 * @returns {Promise<string>}  Board hash as hex string (0x-prefixed)
 */
export async function computeBoardHash(flatBoard, salt) {
  const artifact = await loadCircuit("hash_helper");
  const noir = new Noir(artifact);

  const saltStr =
    typeof salt === "bigint"
      ? "0x" + salt.toString(16)
      : typeof salt === "string" && !salt.startsWith("0x")
      ? "0x" + BigInt(salt).toString(16)
      : String(salt);

  const input = {
    board: flatBoard.map((v) => v.toString()),
    salt: saltStr,
  };

  const { returnValue } = await noir.execute(input);
  // returnValue is the hash as a hex string
  return returnValue;
}

// ---------------------------------------------------------------------------
// Board Validity Proof
// ---------------------------------------------------------------------------

/**
 * Generate a ZK proof that a board is a valid Battleship configuration.
 *
 * The simplified circuit proves:
 *  1. Each cell is 0 or 1
 *  2. Exactly 17 ship cells
 *  3. board_hash = Poseidon2(board || salt)
 *
 * Ship placement rules are validated client-side before proof generation.
 *
 * @param {number[]} flatBoard  64-element array of 0/1
 * @param {string|bigint} salt  Commitment salt
 * @param {string} boardHash  Board hash (hex, from computeBoardHash)
 * @param {Array<[number,number,number,number]>} [ships]  Unused (kept for API compat)
 * @param {Function} [onProgress]  Progress callback (0-100)
 * @returns {Promise<{ proof: Uint8Array, boardHash: string }>}
 */
export async function generateBoardValidityProof(
  flatBoard,
  salt,
  boardHash,
  ships,
  onProgress
) {
  onProgress?.(5);
  const artifact = await loadCircuit("board_validity");
  const noir = new Noir(artifact);
  const backend = await getBackend("board_validity");

  onProgress?.(15);

  const saltStr = toFieldString(salt);
  const boardHashStr = toFieldString(boardHash);

  const input = {
    board: flatBoard.map((v) => v.toString()),
    salt: saltStr,
    board_hash: boardHashStr,
  };

  onProgress?.(25);

  // Generate witness
  const { witness } = await noir.execute(input);
  onProgress?.(50);

  // Generate proof (keccak oracle hash to match Stellar verifier)
  const proofResult = await backend.generateProof(witness, { keccak: true });
  onProgress?.(90);

  onProgress?.(100);
  return {
    proof: proofResult.proof,
    publicInputs: serializePublicInputs(proofResult.publicInputs),
    boardHash: boardHashStr,
  };
}

// ---------------------------------------------------------------------------
// Hit/Miss Proof
// ---------------------------------------------------------------------------

/**
 * Generate a ZK proof that a shot at (x, y) results in hit or miss.
 *
 * @param {number[]} flatBoard  Defender's full board (64 elements)
 * @param {string|bigint} salt  Defender's salt
 * @param {string} boardHash  Defender's board hash
 * @param {number} x  Shot column (0-7)
 * @param {number} y  Shot row (0-7)
 * @param {number} result  1=hit, 0=miss
 * @param {Function} [onProgress]
 * @returns {Promise<{ proof: Uint8Array, result: number }>}
 */
export async function generateHitMissProof(
  flatBoard,
  salt,
  boardHash,
  x,
  y,
  result,
  onProgress
) {
  onProgress?.(5);
  const artifact = await loadCircuit("hit_miss");
  const noir = new Noir(artifact);
  const backend = await getBackend("hit_miss");

  onProgress?.(15);

  const input = {
    board: flatBoard.map((v) => v.toString()),
    salt: toFieldString(salt),
    board_hash: toFieldString(boardHash),
    x: x.toString(),
    y: y.toString(),
    result: result.toString(),
  };

  onProgress?.(25);

  const { witness } = await noir.execute(input);
  onProgress?.(50);

  const proofResult = await backend.generateProof(witness, { keccak: true });
  onProgress?.(90);

  onProgress?.(100);
  return {
    proof: proofResult.proof,
    publicInputs: serializePublicInputs(proofResult.publicInputs),
    result,
  };
}

// ---------------------------------------------------------------------------
// Sonar Scan Proof
// ---------------------------------------------------------------------------

/**
 * Generate a ZK proof of ship count in a rectangular region.
 *
 * @param {number[]} flatBoard  Defender's full board
 * @param {string|bigint} salt  Defender's salt
 * @param {string} boardHash  Defender's board hash
 * @param {number} x1  Region left col
 * @param {number} y1  Region top row
 * @param {number} x2  Region right col
 * @param {number} y2  Region bottom row
 * @param {number} count  Ship cell count in region
 * @param {Function} [onProgress]
 * @returns {Promise<{ proof: Uint8Array, count: number }>}
 */
export async function generateSonarProof(
  flatBoard,
  salt,
  boardHash,
  x1,
  y1,
  x2,
  y2,
  count,
  onProgress
) {
  onProgress?.(5);
  const artifact = await loadCircuit("sonar_scan");
  const noir = new Noir(artifact);
  const backend = await getBackend("sonar_scan");

  onProgress?.(15);

  const input = {
    board: flatBoard.map((v) => v.toString()),
    salt: toFieldString(salt),
    board_hash: toFieldString(boardHash),
    x1: x1.toString(),
    y1: y1.toString(),
    x2: x2.toString(),
    y2: y2.toString(),
    count: count.toString(),
  };

  onProgress?.(25);

  const { witness } = await noir.execute(input);
  onProgress?.(50);

  const proofResult = await backend.generateProof(witness, { keccak: true });
  onProgress?.(90);

  onProgress?.(100);
  return {
    proof: proofResult.proof,
    publicInputs: serializePublicInputs(proofResult.publicInputs),
    count,
  };
}

// ---------------------------------------------------------------------------
// Public Inputs Serialization
// ---------------------------------------------------------------------------

/**
 * Serialize public inputs from bb.js format (array of hex strings)
 * into a flat Uint8Array of concatenated 32-byte big-endian field elements.
 *
 * The Soroban UltraHonk verifier expects public_inputs as raw bytes where
 * each field element occupies exactly 32 bytes in big-endian order.
 *
 * @param {string[]} publicInputs  Array of hex strings from bb.js proof.publicInputs
 * @returns {Uint8Array}  Concatenated 32-byte BE field elements
 */
export function serializePublicInputs(publicInputs) {
  if (!publicInputs || publicInputs.length === 0) {
    return new Uint8Array(0);
  }
  const buf = new Uint8Array(publicInputs.length * 32);
  for (let i = 0; i < publicInputs.length; i++) {
    const hex = publicInputs[i].startsWith("0x")
      ? publicInputs[i].slice(2)
      : publicInputs[i];
    const padded = hex.padStart(64, "0");
    for (let j = 0; j < 32; j++) {
      buf[i * 32 + j] = parseInt(padded.slice(j * 2, j * 2 + 2), 16);
    }
  }
  return buf;
}

// ---------------------------------------------------------------------------
// Utility: Convert board hash to 32-byte Uint8Array
// ---------------------------------------------------------------------------

/**
 * Convert a hex hash string to a 32-byte Uint8Array for use as BytesN<32>
 * in Soroban contract calls.
 *
 * @param {string} hexHash  0x-prefixed hex string
 * @returns {Uint8Array}  32-byte array
 */
export function hashToBytes32(hexHash) {
  const hex = hexHash.startsWith("0x") ? hexHash.slice(2) : hexHash;
  const padded = hex.padStart(64, "0");
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// Local board analysis helpers
// ---------------------------------------------------------------------------

/**
 * Check if a shot is a hit or miss on a flat board.
 * @param {number[]} flatBoard
 * @param {number} x  Column (0-7)
 * @param {number} y  Row (0-7)
 * @returns {number}  1=hit, 0=miss
 */
export function checkShot(flatBoard, x, y) {
  return flatBoard[y * 8 + x] === 1 ? 1 : 0;
}

/**
 * Count ship cells in a rectangular region.
 * @param {number[]} flatBoard
 * @param {number} x1  Left col
 * @param {number} y1  Top row
 * @param {number} x2  Right col
 * @param {number} y2  Bottom row
 * @returns {number}
 */
export function countShipsInRegion(flatBoard, x1, y1, x2, y2) {
  let count = 0;
  for (let row = y1; row <= y2; row++) {
    for (let col = x1; col <= x2; col++) {
      if (flatBoard[row * 8 + col] === 1) count++;
    }
  }
  return count;
}

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

function toFieldString(value) {
  if (typeof value === "bigint") {
    return "0x" + value.toString(16);
  }
  if (typeof value === "string") {
    if (value.startsWith("0x")) return value;
    // Try parsing as decimal
    try {
      return "0x" + BigInt(value).toString(16);
    } catch {
      return value;
    }
  }
  if (typeof value === "number") {
    return "0x" + BigInt(value).toString(16);
  }
  return String(value);
}

/**
 * Generate a cryptographically random salt.
 * @returns {string}  Hex string (0x-prefixed, fits in a Field)
 */
export function generateSalt() {
  const bytes = new Uint8Array(31); // 31 bytes < BN254 field modulus
  crypto.getRandomValues(bytes);
  let hex = "0x";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex;
}
