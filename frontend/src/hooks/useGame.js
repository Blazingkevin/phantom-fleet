/**
 * useGame.js — React hook for game state management.
 *
 * Polls the Soroban contract for game state and provides actions
 * (fire, sonar, respond) that generate ZK proofs and submit transactions.
 *
 * In "offline" mode (no contract deployed), falls back to the local
 * game-store.js for development.
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { useWallet } from "./useWallet";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CONTRACT_ID } from "@/lib/stellar";
import * as contract from "@/lib/contract";
import * as zk from "@/lib/zk";
import { loadBoard, saveBoard } from "@/lib/board-store";
import { gameStore } from "@/lib/game-store";

const POLL_INTERVAL = 4000; // 4 seconds

/**
 * @param {number|string} sessionId
 * @param {object} [options]
 * @param {string} [options.opponentAddress]  The opponent's Stellar address (for start_game)
 */
export function useGame(sessionId, options = {}) {
  const { publicKey, connected } = useWallet();
  const { opponentAddress } = options;
  const queryClient = useQueryClient();
  const [proofStatus, setProofStatus] = useState(null); // { type, progress, status }
  const [localBoard, setLocalBoard] = useState(null);
  const isOnChain = !!CONTRACT_ID;

  // -----------------------------------------------------------------------
  // Load local board from IndexedDB on mount
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (!sessionId || !publicKey) return;
    loadBoard(sessionId, publicKey).then((data) => {
      if (data) setLocalBoard(data);
    });
  }, [sessionId, publicKey]);

  // -----------------------------------------------------------------------
  // Poll contract state
  // -----------------------------------------------------------------------
  const {
    data: gameState,
    isLoading,
    error: pollError,
  } = useQuery({
    queryKey: ["game", sessionId],
    queryFn: async () => {
      if (isOnChain) {
        return contract.getGame(Number(sessionId));
      }
      // Offline fallback: use local game store
      const sessions = gameStore.sessions.filter({
        session_id: String(sessionId),
      });
      return sessions[0] || null;
    },
    refetchInterval: POLL_INTERVAL,
    enabled: !!sessionId,
  });

  // -----------------------------------------------------------------------
  // Derived state
  // -----------------------------------------------------------------------
  const isPlayer1 =
    gameState && publicKey && gameState.player1 === publicKey;
  const isPlayer2 =
    gameState && publicKey && gameState.player2 === publicKey;
  const isMyTurn =
    gameState && publicKey && gameState.current_turn === publicKey;
  const myBoardCommitted = isPlayer1
    ? gameState?.player1_committed
    : isPlayer2
    ? gameState?.player2_committed
    : false;
  const opponentBoardCommitted = isPlayer1
    ? gameState?.player2_committed
    : isPlayer2
    ? gameState?.player1_committed
    : false;

  // -----------------------------------------------------------------------
  // Actions
  // -----------------------------------------------------------------------

  /**
   * Commit a board with ZK proof of validity.
   *
   * @param {number[]} flatBoard  64-element array of 0/1
   * @param {Array<[number,number,number,number]>} ships  5 ships [row, col, isHoriz, len]
   * @param {number[][]} displayBoard  8x8 board for display
   * @param {object} shipPositions  { shipId: [{x,y},...] }
   */
  const commitBoard = useCallback(
    async (flatBoard, ships, displayBoard, shipPositions) => {
      if (!publicKey || !sessionId) throw new Error("Not connected");

      setProofStatus({ type: "board_validity", progress: 0, status: "generating" });

      try {
        // Generate salt
        const salt = zk.generateSalt();

        // Compute board hash
        setProofStatus({ type: "board_validity", progress: 10, status: "hashing" });
        const boardHash = await zk.computeBoardHash(flatBoard, salt);

        // Generate proof
        setProofStatus({ type: "board_validity", progress: 20, status: "proving" });
        const { proof, publicInputs } = await zk.generateBoardValidityProof(
          flatBoard,
          salt,
          boardHash,
          ships,
          (pct) =>
            setProofStatus({
              type: "board_validity",
              progress: 20 + pct * 0.6,
              status: "proving",
            })
        );

        // Save board locally (never sent to chain)
        const boardData = {
          flatBoard,
          board: displayBoard,
          salt,
          boardHash,
          ships,
          shipPositions,
        };
        await saveBoard(sessionId, publicKey, boardData);
        setLocalBoard(boardData);

        // Submit to contract
        setProofStatus({ type: "board_validity", progress: 85, status: "submitting" });

        if (isOnChain) {
          // Ensure on-chain game exists; call start_game if needed
          const existingGame = await contract.getGame(Number(sessionId));
          console.log("[useGame] getGame result:", existingGame);
          if (!existingGame) {
            setProofStatus({ type: "board_validity", progress: 86, status: "creating game on-chain" });
            // Read local session to get both player addresses
            const LOCAL_SESSIONS_KEY = "pf_lobby_sessions";
            let localSessions = [];
            try {
              localSessions = JSON.parse(localStorage.getItem(LOCAL_SESSIONS_KEY) || "[]");
            } catch {}
            const localSession = localSessions.find((s) => String(s.session_id) === String(sessionId));
            const p1 = localSession?.player1 || publicKey;
            // Use opponentAddress (from URL/UI), or local session player2
            const p2 = opponentAddress
              || localSession?.player2
              || null;
            if (!p2 || p1 === p2) {
              throw new Error(
                "Opponent address required. Enter your opponent's Stellar address (G...) " +
                "in the field below the grid before committing."
              );
            }
            console.log("[useGame] start_game players:", { p1, p2 });
            console.log("[useGame] Calling start_game:", { sessionId, p1, p2 });
            await contract.startGame(publicKey, Number(sessionId), p1, p2, 0, 0);
            console.log("[useGame] start_game confirmed, waiting for RPC sync...");
            // Wait for RPC to update sequence number and ledger state after start_game tx
            await new Promise((r) => setTimeout(r, 4000));
          }

          const hashBytes = zk.hashToBytes32(boardHash);
          console.log("[useGame] Calling commit_board:", { sessionId, boardHash });
          // Board validity proof verified locally (browser); only hash committed on-chain
          const result = await contract.commitBoard(
            publicKey,
            Number(sessionId),
            publicKey,
            hashBytes
          );
          setProofStatus({
            type: "board_validity",
            progress: 100,
            status: "verified",
            txHash: result.hash,
            explorerUrl: result.explorerUrl,
          });
          queryClient.invalidateQueries({ queryKey: ["game", sessionId] });
          return result;
        } else {
          // Offline mode: update local store
          await simulateDelay(500);
          const sessions = gameStore.sessions.filter({
            session_id: String(sessionId),
          });
          if (sessions[0]) {
            const updateData = isPlayer1
              ? { player1_committed: true, player1_board_hash: boardHash }
              : { player2_committed: true, player2_board_hash: boardHash };
            const otherCommitted = isPlayer1
              ? sessions[0].player2_committed
              : sessions[0].player1_committed;
            if (otherCommitted) updateData.status = "battle";
            gameStore.sessions.update(sessions[0].id, updateData);
          }
          const mockTx = generateMockHash();
          setProofStatus({
            type: "board_validity",
            progress: 100,
            status: "verified",
            txHash: mockTx,
            explorerUrl: `https://stellar.expert/explorer/testnet/tx/${mockTx}`,
          });
          queryClient.invalidateQueries({ queryKey: ["game", sessionId] });
          return { hash: mockTx };
        }
      } catch (err) {
        setProofStatus({
          type: "board_validity",
          progress: 0,
          status: "error",
          error: err.message,
        });
        throw err;
      }
    },
    [publicKey, sessionId, isOnChain, isPlayer1, opponentAddress, queryClient]
  );

  /**
   * Fire a shot at (x, y).
   */
  const fireShot = useCallback(
    async (x, y) => {
      if (!publicKey || !sessionId) throw new Error("Not connected");

      setProofStatus({ type: "fire_shot", progress: 50, status: "submitting" });

      try {
        if (isOnChain) {
          const result = await contract.fireShot(
            publicKey,
            Number(sessionId),
            publicKey,
            x,
            y
          );
          setProofStatus({
            type: "fire_shot",
            progress: 100,
            status: "confirmed",
            txHash: result.hash,
            explorerUrl: result.explorerUrl,
          });
          queryClient.invalidateQueries({ queryKey: ["game", sessionId] });
          return result;
        } else {
          await simulateDelay(300);
          const mockTx = generateMockHash();
          setProofStatus({
            type: "fire_shot",
            progress: 100,
            status: "confirmed",
            txHash: mockTx,
          });
          return { hash: mockTx };
        }
      } catch (err) {
        setProofStatus({ type: "fire_shot", progress: 0, status: "error", error: err.message });
        throw err;
      }
    },
    [publicKey, sessionId, isOnChain, queryClient]
  );

  /**
   * Respond to a pending shot with a ZK proof.
   *
   * Automatically reads the local board, computes hit/miss, and generates proof.
   */
  const respondShot = useCallback(
    async (shotX, shotY) => {
      if (!publicKey || !sessionId || !localBoard)
        throw new Error("Not connected or no board");

      setProofStatus({ type: "hit_miss", progress: 0, status: "generating" });

      try {
        const { flatBoard, salt, boardHash } = localBoard;
        const result = zk.checkShot(flatBoard, shotX, shotY);

        const { proof, publicInputs } = await zk.generateHitMissProof(
          flatBoard,
          salt,
          boardHash,
          shotX,
          shotY,
          result,
          (pct) =>
            setProofStatus({
              type: "hit_miss",
              progress: pct * 0.8,
              status: "proving",
            })
        );

        setProofStatus({ type: "hit_miss", progress: 85, status: "submitting" });

        if (isOnChain) {
          const txResult = await contract.respondShot(
            publicKey,
            Number(sessionId),
            publicKey,
            result,
            publicInputs
          );
          setProofStatus({
            type: "hit_miss",
            progress: 100,
            status: "verified",
            txHash: txResult.hash,
            explorerUrl: txResult.explorerUrl,
          });
          queryClient.invalidateQueries({ queryKey: ["game", sessionId] });
          return { ...txResult, result };
        } else {
          await simulateDelay(300);
          const mockTx = generateMockHash();
          setProofStatus({
            type: "hit_miss",
            progress: 100,
            status: "verified",
            txHash: mockTx,
          });
          return { hash: mockTx, result };
        }
      } catch (err) {
        setProofStatus({ type: "hit_miss", progress: 0, status: "error", error: err.message });
        throw err;
      }
    },
    [publicKey, sessionId, localBoard, isOnChain, queryClient]
  );

  /**
   * Request a sonar scan of a region.
   */
  const requestSonar = useCallback(
    async (x1, y1, x2, y2) => {
      if (!publicKey || !sessionId) throw new Error("Not connected");

      setProofStatus({ type: "sonar_request", progress: 50, status: "submitting" });

      try {
        if (isOnChain) {
          const result = await contract.requestSonar(
            publicKey,
            Number(sessionId),
            publicKey,
            x1, y1, x2, y2
          );
          setProofStatus({
            type: "sonar_request",
            progress: 100,
            status: "confirmed",
            txHash: result.hash,
            explorerUrl: result.explorerUrl,
          });
          queryClient.invalidateQueries({ queryKey: ["game", sessionId] });
          return result;
        } else {
          await simulateDelay(300);
          const mockTx = generateMockHash();
          setProofStatus({
            type: "sonar_request",
            progress: 100,
            status: "confirmed",
            txHash: mockTx,
          });
          return { hash: mockTx };
        }
      } catch (err) {
        setProofStatus({ type: "sonar_request", progress: 0, status: "error", error: err.message });
        throw err;
      }
    },
    [publicKey, sessionId, isOnChain, queryClient]
  );

  /**
   * Respond to a pending sonar with a ZK proof.
   */
  const respondSonar = useCallback(
    async (x1, y1, x2, y2) => {
      if (!publicKey || !sessionId || !localBoard)
        throw new Error("Not connected or no board");

      setProofStatus({ type: "sonar", progress: 0, status: "generating" });

      try {
        const { flatBoard, salt, boardHash } = localBoard;
        const count = zk.countShipsInRegion(flatBoard, x1, y1, x2, y2);

        const { proof, publicInputs } = await zk.generateSonarProof(
          flatBoard,
          salt,
          boardHash,
          x1, y1, x2, y2,
          count,
          (pct) =>
            setProofStatus({
              type: "sonar",
              progress: pct * 0.8,
              status: "proving",
            })
        );

        setProofStatus({ type: "sonar", progress: 85, status: "submitting" });

        if (isOnChain) {
          const txResult = await contract.respondSonar(
            publicKey,
            Number(sessionId),
            publicKey,
            count,
            publicInputs
          );
          setProofStatus({
            type: "sonar",
            progress: 100,
            status: "verified",
            txHash: txResult.hash,
            explorerUrl: txResult.explorerUrl,
          });
          queryClient.invalidateQueries({ queryKey: ["game", sessionId] });
          return { ...txResult, count };
        } else {
          await simulateDelay(300);
          const mockTx = generateMockHash();
          setProofStatus({
            type: "sonar",
            progress: 100,
            status: "verified",
            txHash: mockTx,
          });
          return { hash: mockTx, count };
        }
      } catch (err) {
        setProofStatus({ type: "sonar", progress: 0, status: "error", error: err.message });
        throw err;
      }
    },
    [publicKey, sessionId, localBoard, isOnChain, queryClient]
  );

  const clearProofStatus = useCallback(() => setProofStatus(null), []);

  return {
    // State
    gameState,
    localBoard,
    isLoading,
    pollError,
    proofStatus,
    isOnChain,

    // Derived
    isPlayer1,
    isPlayer2,
    isMyTurn,
    myBoardCommitted,
    opponentBoardCommitted,

    // Actions
    commitBoard,
    fireShot,
    respondShot,
    requestSonar,
    respondSonar,
    clearProofStatus,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function simulateDelay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function generateMockHash() {
  const chars = "0123456789abcdef";
  let hash = "";
  for (let i = 0; i < 64; i++) {
    hash += chars[Math.floor(Math.random() * 16)];
  }
  return hash;
}

export default useGame;
