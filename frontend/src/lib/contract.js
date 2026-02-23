/**
 * contract.js — Typed Soroban contract bindings for Phantom Fleet.
 *
 * Each function corresponds to a contract method and handles XDR
 * encoding/decoding so the rest of the app works with plain JS values.
 */

import {
  CONTRACT_ID,
  StellarSdk,
  buildContractOp,
  signAndSubmit,
  callReadOnly,
} from "./stellar";

const { nativeToScVal, scValToNative, Address, xdr } = StellarSdk;

// ---------------------------------------------------------------------------
// Helper: encode types to ScVal
// ---------------------------------------------------------------------------

function toAddress(addr) {
  return new Address(addr).toScVal();
}

function toU32(n) {
  return nativeToScVal(n, { type: "u32" });
}

function toI128(n) {
  return nativeToScVal(n, { type: "i128" });
}

function toBytes(uint8Array) {
  return xdr.ScVal.scvBytes(Buffer.from(uint8Array));
}

function toBytesN32(uint8Array) {
  return xdr.ScVal.scvBytes(Buffer.from(uint8Array.slice(0, 32)));
}

// ---------------------------------------------------------------------------
// Contract Methods
// ---------------------------------------------------------------------------

/**
 * Start a new game session. Both players must sign via Freighter (the
 * contract requires `require_auth_for_args` for each).
 */
export async function startGame(
  publicKey,
  sessionId,
  player1,
  player2,
  player1Points = 0,
  player2Points = 0,
  opts = {}
) {
  const contractId = opts.contractId || CONTRACT_ID;
  const op = buildContractOp(contractId, "start_game", [
    toU32(sessionId),
    toAddress(player1),
    toAddress(player2),
    toI128(player1Points),
    toI128(player2Points),
  ]);
  return signAndSubmit(publicKey, op, opts);
}

/**
 * Commit a board by submitting a ZK proof of board validity.
 *
 * @param {string} publicKey  Signer
 * @param {number} sessionId  Game session ID
 * @param {string} player  Player address
 * @param {Uint8Array} boardHash  32-byte board hash
 */
export async function commitBoard(
  publicKey,
  sessionId,
  player,
  boardHash,
  opts = {}
) {
  const contractId = opts.contractId || CONTRACT_ID;
  const op = buildContractOp(contractId, "commit_board", [
    toU32(sessionId),
    toAddress(player),
    toBytesN32(boardHash),
  ]);
  return signAndSubmit(publicKey, op, opts);
}

/**
 * Fire a shot at coordinates (x, y) on the opponent's board.
 */
export async function fireShot(
  publicKey,
  sessionId,
  attacker,
  x,
  y,
  opts = {}
) {
  const contractId = opts.contractId || CONTRACT_ID;
  const op = buildContractOp(contractId, "fire_shot", [
    toU32(sessionId),
    toAddress(attacker),
    toU32(x),
    toU32(y),
  ]);
  return signAndSubmit(publicKey, op, opts);
}

/**
 * Respond to a pending shot with a ZK proof of hit/miss.
 *
 * @param {number} result  1=hit, 0=miss
 * @param {Uint8Array} publicInputs  Serialized public inputs (validated on-chain)
 */
export async function respondShot(
  publicKey,
  sessionId,
  defender,
  result,
  publicInputs,
  opts = {}
) {
  const contractId = opts.contractId || CONTRACT_ID;
  const op = buildContractOp(contractId, "respond_shot", [
    toU32(sessionId),
    toAddress(defender),
    toU32(result),
    toBytes(publicInputs),
  ]);
  return signAndSubmit(publicKey, op, opts);
}

/**
 * Request a sonar scan of a rectangular region.
 */
export async function requestSonar(
  publicKey,
  sessionId,
  attacker,
  x1,
  y1,
  x2,
  y2,
  opts = {}
) {
  const contractId = opts.contractId || CONTRACT_ID;
  const op = buildContractOp(contractId, "request_sonar", [
    toU32(sessionId),
    toAddress(attacker),
    toU32(x1),
    toU32(y1),
    toU32(x2),
    toU32(y2),
  ]);
  return signAndSubmit(publicKey, op, opts);
}

/**
 * Respond to a sonar scan with a ZK proof.
 *
 * @param {number} count  Ship cell count in region
 * @param {Uint8Array} publicInputs  Serialized public inputs (validated on-chain)
 */
export async function respondSonar(
  publicKey,
  sessionId,
  defender,
  count,
  publicInputs,
  opts = {}
) {
  const contractId = opts.contractId || CONTRACT_ID;
  const op = buildContractOp(contractId, "respond_sonar", [
    toU32(sessionId),
    toAddress(defender),
    toU32(count),
    toBytes(publicInputs),
  ]);
  return signAndSubmit(publicKey, op, opts);
}

// ---------------------------------------------------------------------------
// Read-Only Methods
// ---------------------------------------------------------------------------

/**
 * Get the full game state from the contract.
 * Returns a plain JS object with all game fields.
 */
export async function getGame(sessionId, opts = {}) {
  const contractId = opts.contractId || CONTRACT_ID;
  try {
    const result = await callReadOnly(contractId, "get_game", [
      toU32(sessionId),
    ]);
    return parseGameState(result);
  } catch (err) {
    // Game not found
    if (err.message?.includes("GameNotFound") || err.message?.includes("#1")) {
      return null;
    }
    throw err;
  }
}

/**
 * Get the pending shot for a game session.
 * Returns { attacker, x, y } or null if no pending shot.
 */
export async function getPendingShot(sessionId, opts = {}) {
  const contractId = opts.contractId || CONTRACT_ID;
  try {
    const result = await callReadOnly(contractId, "get_pending_shot", [
      toU32(sessionId),
    ]);
    const native = scValToNative(result);
    return { attacker: native.attacker, x: native.x, y: native.y };
  } catch (err) {
    if (err.message?.includes("NoPendingShot") || err.message?.includes("#9")) {
      return null;
    }
    throw err;
  }
}

/**
 * Get the pending sonar request for a game session.
 * Returns { attacker, x1, y1, x2, y2 } or null if no pending sonar.
 */
export async function getPendingSonar(sessionId, opts = {}) {
  const contractId = opts.contractId || CONTRACT_ID;
  try {
    const result = await callReadOnly(contractId, "get_pending_sonar", [
      toU32(sessionId),
    ]);
    const native = scValToNative(result);
    return {
      attacker: native.attacker,
      x1: native.x1,
      y1: native.y1,
      x2: native.x2,
      y2: native.y2,
    };
  } catch (err) {
    if (err.message?.includes("NoPendingSonar") || err.message?.includes("#10")) {
      return null;
    }
    throw err;
  }
}

/**
 * Get admin address.
 */
export async function getAdmin(opts = {}) {
  const contractId = opts.contractId || CONTRACT_ID;
  const result = await callReadOnly(contractId, "get_admin", []);
  return scValToNative(result);
}

/**
 * Get Game Hub address.
 */
export async function getHub(opts = {}) {
  const contractId = opts.contractId || CONTRACT_ID;
  const result = await callReadOnly(contractId, "get_hub", []);
  return scValToNative(result);
}

// ---------------------------------------------------------------------------
// State Parsing
// ---------------------------------------------------------------------------

/**
 * Parse a Game struct ScVal into a plain JS object.
 */
function parseGameState(scVal) {
  if (!scVal) return null;
  try {
    const native = scValToNative(scVal);
    return {
      player1: native.player1,
      player2: native.player2,
      player1_points: Number(native.player1_points),
      player2_points: Number(native.player2_points),
      player1_board_hash: native.player1_board_hash,
      player2_board_hash: native.player2_board_hash,
      player1_committed: native.player1_committed,
      player2_committed: native.player2_committed,
      current_turn: native.current_turn,
      player1_hits_taken: native.player1_hits_taken,
      player2_hits_taken: native.player2_hits_taken,
      status: parseGameStatus(native.status),
      winner: native.winner ?? null,
      has_pending_shot: native.has_pending_shot,
      has_pending_sonar: native.has_pending_sonar,
      shot_count: native.shot_count,
      sonar_count: native.sonar_count,
      last_sonar_result: native.last_sonar_result ?? null,
    };
  } catch {
    // Fallback: try to work with raw native conversion
    return scValToNative(scVal);
  }
}

function parseGameStatus(status) {
  // Soroban enum status comes as a number or object
  if (typeof status === "string") return status.toLowerCase();
  if (typeof status === "number") {
    return ["setup", "active", "ended"][status] || "unknown";
  }
  // It might be an object like { Setup: undefined }
  if (typeof status === "object") {
    const key = Object.keys(status)[0];
    return key?.toLowerCase() || "unknown";
  }
  return "unknown";
}
