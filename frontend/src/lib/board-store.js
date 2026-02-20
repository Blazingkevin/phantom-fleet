/**
 * board-store.js — IndexedDB storage for private board data.
 *
 * Stores each player's board, salt, ship placements, and board hash
 * per session. This data NEVER leaves the browser.
 */

const DB_NAME = "phantom_fleet";
const DB_VERSION = 1;
const STORE_NAME = "boards";

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function makeKey(sessionId, playerAddress) {
  return `${sessionId}:${playerAddress}`;
}

/**
 * Store the player's private board data.
 *
 * @param {number} sessionId
 * @param {string} playerAddress  Stellar public key
 * @param {object} data
 * @param {number[]} data.flatBoard  64-element array of 0/1
 * @param {number[][]} data.board  8x8 board (for display)
 * @param {string} data.salt  Hex salt
 * @param {string} data.boardHash  Hex board hash
 * @param {Array} data.ships  Ship placement data (for proof generation)
 * @param {object} data.shipPositions  Ship positions map { shipId: [{x,y},...] }
 */
export async function saveBoard(sessionId, playerAddress, data) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.put({
      key: makeKey(sessionId, playerAddress),
      sessionId,
      playerAddress,
      ...data,
      savedAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Retrieve the player's private board data.
 *
 * @param {number} sessionId
 * @param {string} playerAddress
 * @returns {Promise<object|null>}
 */
export async function loadBoard(sessionId, playerAddress) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(makeKey(sessionId, playerAddress));
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Delete board data for a session.
 */
export async function deleteBoard(sessionId, playerAddress) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.delete(makeKey(sessionId, playerAddress));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * List all stored boards (for development/debugging).
 */
export async function listBoards() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
