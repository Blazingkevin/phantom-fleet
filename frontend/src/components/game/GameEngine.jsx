// Game Engine - manages local game state, board encoding, simulated proofs
// In production, this would interface with Soroban contracts and bb.js

const BOARD_SIZE = 8;
const TOTAL_SHIP_CELLS = 5 + 4 + 3 + 3 + 2; // 17

// Create empty 8x8 board
export function createEmptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () =>
    Array.from({ length: BOARD_SIZE }, () => "water")
  );
}

// Create empty tracking board (for opponent)
export function createTrackingBoard() {
  return Array.from({ length: BOARD_SIZE }, () =>
    Array.from({ length: BOARD_SIZE }, () => "water")
  );
}

// Flatten board to [u8;64] array (row-major, 0=empty, 1=ship)
export function encodeBoardFlat(board) {
  const flat = [];
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      flat.push(board[y][x] === "ship" ? 1 : 0);
    }
  }
  return flat;
}

// Validate ship placement
export function canPlaceShip(board, x, y, size, orientation) {
  for (let i = 0; i < size; i++) {
    const cx = orientation === "horizontal" ? x + i : x;
    const cy = orientation === "vertical" ? y + i : y;
    if (cx >= BOARD_SIZE || cy >= BOARD_SIZE) return false;
    if (board[cy][cx] === "ship") return false;
  }
  return true;
}

// Place a ship on the board
export function placeShip(board, x, y, size, orientation, shipId) {
  const newBoard = board.map(row => [...row]);
  for (let i = 0; i < size; i++) {
    const cx = orientation === "horizontal" ? x + i : x;
    const cy = orientation === "vertical" ? y + i : y;
    newBoard[cy][cx] = "ship";
  }
  return newBoard;
}

// Remove a ship from the board by id (using positions map)
export function removeShip(board, positions) {
  const newBoard = board.map(row => [...row]);
  positions.forEach(({ x, y }) => {
    newBoard[y][x] = "water";
  });
  return newBoard;
}

// Get ship positions for placement preview
export function getShipPositions(x, y, size, orientation) {
  const positions = [];
  for (let i = 0; i < size; i++) {
    const cx = orientation === "horizontal" ? x + i : x;
    const cy = orientation === "vertical" ? y + i : y;
    if (cx < BOARD_SIZE && cy < BOARD_SIZE) {
      positions.push({ x: cx, y: cy });
    }
  }
  return positions;
}

// Check if board has all ships placed correctly
export function isBoardComplete(board) {
  let shipCells = 0;
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[y][x] === "ship") shipCells++;
    }
  }
  return shipCells === TOTAL_SHIP_CELLS;
}

// Simulated Poseidon2 hash (in production, use aligned JS implementation)
export function computeBoardHash(flatBoard, salt) {
  let hash = salt || BigInt(Math.floor(Math.random() * 2 ** 32));
  for (let i = 0; i < flatBoard.length; i++) {
    hash = hash ^ BigInt(flatBoard[i] * (i + 1) * 31);
    hash = (hash * BigInt(0x9e3779b97f4a7c15n)) & BigInt("0xFFFFFFFFFFFFFFFF");
  }
  return { hash: hash.toString(16), salt };
}

// Simulated proof generation (in production, use bb.js UltraHonk)
export async function generateBoardValidityProof(board, salt) {
  await simulateDelay(800);
  const flatBoard = encodeBoardFlat(board);
  const { hash } = computeBoardHash(flatBoard, salt);
  return {
    proof: new Uint8Array(32).fill(1), // mock proof
    hash,
    type: "board_validity",
  };
}

export async function generateHitMissProof(board, salt, x, y, result) {
  await simulateDelay(600);
  return {
    proof: new Uint8Array(32).fill(2),
    type: "hit_miss",
    result,
    x,
    y,
  };
}

export async function generateSonarProof(board, salt, x1, y1, x2, y2) {
  await simulateDelay(700);
  let count = 0;
  for (let cy = y1; cy <= y2; cy++) {
    for (let cx = x1; cx <= x2; cx++) {
      if (board[cy]?.[cx] === "ship") count++;
    }
  }
  return {
    proof: new Uint8Array(32).fill(3),
    type: "sonar",
    count,
    region: { x1, y1, x2, y2 },
  };
}

// Check shot against board
export function checkShot(board, x, y) {
  return board[y]?.[x] === "ship" ? "hit" : "miss";
}

// Count total hits needed to win
export function checkWinCondition(hits) {
  return hits >= TOTAL_SHIP_CELLS;
}

// Generate mock tx hash
export function generateMockTxHash() {
  const chars = "0123456789abcdef";
  let hash = "";
  for (let i = 0; i < 64; i++) {
    hash += chars[Math.floor(Math.random() * 16)];
  }
  return hash;
}

// Generate Stellar Explorer link (testnet)
export function getStellarExplorerLink(txHash) {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}

function simulateDelay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Generate random board for opponent (AI)
export function generateRandomBoard() {
  const ships = [5, 4, 3, 3, 2];
  let board = createEmptyBoard();

  for (const size of ships) {
    let placed = false;
    let attempts = 0;
    while (!placed && attempts < 200) {
      attempts++;
      const orientation = Math.random() > 0.5 ? "horizontal" : "vertical";
      const maxX = orientation === "horizontal" ? BOARD_SIZE - size : BOARD_SIZE - 1;
      const maxY = orientation === "vertical" ? BOARD_SIZE - size : BOARD_SIZE - 1;
      const x = Math.floor(Math.random() * (maxX + 1));
      const y = Math.floor(Math.random() * (maxY + 1));

      if (canPlaceShip(board, x, y, size, orientation)) {
        board = placeShip(board, x, y, size, orientation);
        placed = true;
      }
    }
  }

  return board;
}

export { BOARD_SIZE, TOTAL_SHIP_CELLS };