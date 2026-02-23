import React, { useState, useEffect, useCallback, useRef } from "react";
import { useWallet } from "@/hooks/useWallet";
import { useGame } from "@/hooks/useGame";
import { getPendingShot, getPendingSonar } from "@/lib/contract";
import { createPageUrl } from "@/utils";
import { motion } from "framer-motion";
import {
  Crosshair,
  Radar,
  Shield,
  Trophy,
  Info,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import BattleGrid from "@/components/game/BattleGrid";
import TurnIndicator from "@/components/game/TurnIndicator";
import ShotHistory from "@/components/game/ShotHistory";
import SonarOverlay, { useSonar } from "@/components/game/SonarOverlay";
import ProofStatusModal from "@/components/game/ProofStatusModal";
import {
  createEmptyBoard,
  createTrackingBoard,
  TOTAL_SHIP_CELLS,
} from "@/components/game/GameEngine";

/**
 * Battle — The main gameplay page.
 *
 * Uses useGame() to poll the Soroban contract for game state and provides
 * actions (fireShot, respondShot, requestSonar, respondSonar) that
 * generate ZK proofs and submit transactions.
 *
 * Each player runs this page in their own browser/wallet. No DevWalletSwitcher.
 *
 * Turn flow on-chain:
 *   1. Attacker fires a shot → contract.fireShot()
 *   2. Defender sees pending shot → auto-responds with ZK proof → contract.respondShot()
 *   3. Sonar: Attacker requests → Defender responds with ZK proof
 */

export default function Battle() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get("session");

  const { connected, publicKey } = useWallet();
  const {
    gameState,
    localBoard,
    isLoading,
    pollError,
    proofStatus,
    isOnChain,
    isPlayer1,
    isPlayer2,
    isMyTurn,
    myBoardCommitted,
    opponentBoardCommitted,
    fireShot: fireShotAction,
    respondShot: respondShotAction,
    requestSonar: requestSonarAction,
    respondSonar: respondSonarAction,
    clearProofStatus,
  } = useGame(sessionId);

  const [actionMode, setActionMode] = useState("fire"); // fire | sonar
  const [hoverCell, setHoverCell] = useState(null);
  const [trackingBoard, setTrackingBoard] = useState(createTrackingBoard());
  const [shotLog, setShotLog] = useState([]);
  const [myHits, setMyHits] = useState(0);
  const [opponentHits, setOpponentHits] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [winner, setWinner] = useState(null);
  const [pendingAction, setPendingAction] = useState(false);
  const [sonarStartCell, setSonarStartCell] = useState(null);
  const [sonarEndCell, setSonarEndCell] = useState(null);
  const autoRespondLockRef = useRef(false);
  const shotLogInitialized = useRef(false);

  // ---------------------------------------------------------------------------
  // Persist shot log to localStorage so it survives page refreshes
  // ---------------------------------------------------------------------------
  const shotLogKey = sessionId && publicKey ? `pf_shotlog_${sessionId}_${publicKey}` : null;

  // Load shot log from localStorage on mount
  useEffect(() => {
    if (!shotLogKey || shotLogInitialized.current) return;
    try {
      const saved = localStorage.getItem(shotLogKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setShotLog(parsed);
          // Rebuild tracking board from saved shot log
          const board = createTrackingBoard();
          parsed.forEach((shot) => {
            if (shot.player === publicKey && shot.x < 8 && shot.y < 8) {
              if (shot.result === "hit") board[shot.y][shot.x] = "hit";
              else if (shot.result === "miss") board[shot.y][shot.x] = "miss";
            }
          });
          setTrackingBoard(board);
        }
      }
    } catch (e) {
      console.warn("[Battle] Failed to load shot log from localStorage:", e);
    }
    shotLogInitialized.current = true;
  }, [shotLogKey, publicKey]);

  // Save shot log to localStorage whenever it changes
  useEffect(() => {
    if (!shotLogKey || !shotLogInitialized.current) return;
    try {
      localStorage.setItem(shotLogKey, JSON.stringify(shotLog));
    } catch (e) {
      console.warn("[Battle] Failed to save shot log:", e);
    }
  }, [shotLog, shotLogKey]);

  const {
    sonarActive,
    sonarResult,
    sonarRegions,
    activateSonar,
    deactivateSonar,
    completeSonar,
  } = useSonar();

  // Derive turn information from contract state
  const turnNumber = gameState?.shot_count || 0;
  const player1Addr = gameState?.player1 || "";
  const player2Addr = gameState?.player2 || "";

  // Track hit counts from contract state
  useEffect(() => {
    if (!gameState) return;
    // player1_hits_taken = how many hits player1's board took (from player2)
    // So player2's hits scored = player1_hits_taken and vice versa
    if (isPlayer1) {
      setMyHits(gameState.player2_hits_taken || 0); // hits I scored on opponent
      setOpponentHits(gameState.player1_hits_taken || 0); // hits opponent scored on me
    } else if (isPlayer2) {
      setMyHits(gameState.player1_hits_taken || 0);
      setOpponentHits(gameState.player2_hits_taken || 0);
    }

    // Check game over
    if (gameState.status === "ended") {
      setGameOver(true);
      if (gameState.winner) {
        setWinner(gameState.winner === publicKey ? "me" : "opponent");
      }
    }
  }, [gameState, isPlayer1, isPlayer2, publicKey]);

  // Auto-respond to pending shots (opponent fired, we need to prove hit/miss)
  // NOTE: fire_shot does NOT change current_turn. After fire_shot,
  // current_turn is still the attacker and has_pending_shot is true.
  // The DEFENDER (non-attacker) must respond. Since current_turn stays
  // on the attacker, the defender is the one where isMyTurn is FALSE.
  useEffect(() => {
    if (!gameState || !localBoard || pendingAction || autoRespondLockRef.current) return;

    // When there's a pending shot, the defender (NOT the current_turn holder) must respond
    if (gameState.has_pending_shot && !isMyTurn && localBoard) {
      handleAutoRespondShot();
    }

    // Same logic for pending sonar
    if (gameState.has_pending_sonar && !isMyTurn && localBoard) {
      handleAutoRespondSonar();
    }
  }, [gameState?.has_pending_shot, gameState?.has_pending_sonar, isMyTurn, localBoard]);

  const getTxLink = (result) => {
    if (!result) return null;
    return result.explorerUrl || (result.hash ? `https://stellar.expert/explorer/testnet/tx/${result.hash}` : null);
  };

  /**
   * Auto-respond to an incoming shot with a ZK hit/miss proof.
   * Uses a ref lock to prevent concurrent executions from React effect re-runs.
   */
  const handleAutoRespondShot = async () => {
    if (pendingAction || autoRespondLockRef.current) return;
    autoRespondLockRef.current = true;
    setPendingAction(true);

    try {
      // Brief delay to ensure fire_shot tx is fully finalized on-chain
      await new Promise((r) => setTimeout(r, 3000));

      toast.info("Incoming shot detected! Generating ZK proof...");
      const shot = await getPendingShot(Number(sessionId));
      if (shot) {
        const result = await respondShotAction(shot.x, shot.y);
        if (result) {
          const hitOrMiss = result.result === 1 ? "hit" : "miss";
          const txLink = getTxLink(result);
          addShotToLog("opponent", shot.x, shot.y, hitOrMiss, txLink);
          toast.success(`Responded to shot at (${shot.x}, ${shot.y}): ${hitOrMiss === "hit" ? "Hit!" : "Miss"}`);
        }
      } else {
        console.warn("[Battle] getPendingShot returned null — shot may not be finalized yet");
      }
    } catch (err) {
      console.error("Auto-respond shot failed:", err);
      toast.error("Failed to respond to shot: " + err.message);
    } finally {
      setPendingAction(false);
      autoRespondLockRef.current = false;
    }
  };

  /**
   * Auto-respond to an incoming sonar scan with a ZK proof.
   */
  const handleAutoRespondSonar = async () => {
    if (pendingAction || autoRespondLockRef.current) return;
    autoRespondLockRef.current = true;
    setPendingAction(true);

    try {
      await new Promise((r) => setTimeout(r, 3000));
      toast.info("Incoming sonar scan! Generating ZK proof...");
      const sonar = await getPendingSonar(Number(sessionId));
      if (sonar) {
        const result = await respondSonarAction(sonar.x1, sonar.y1, sonar.x2, sonar.y2);
        if (result) {
          addShotToLog("opponent", sonar.x1, sonar.y1, "sonar", getTxLink(result), result.count);
          toast.success(`Sonar responded: ${result.count} ship cells in region`);
        }
      }
    } catch (err) {
      console.error("Auto-respond sonar failed:", err);
      toast.error("Failed to respond to sonar: " + err.message);
    } finally {
      setPendingAction(false);
      autoRespondLockRef.current = false;
    }
  };

  /**
   * Fire a shot at coordinates (x, y).
   */
  const handleFireShot = async (x, y) => {
    if (!isMyTurn || gameOver || actionMode !== "fire" || pendingAction) return;
    if (trackingBoard[y][x] !== "water") return;

    // Capture opponent's hit count BEFORE firing so we can detect hit vs miss later
    const hitsBeforeFire = isPlayer1
      ? (gameState?.player2_hits_taken || 0)
      : (gameState?.player1_hits_taken || 0);

    setPendingAction(true);
    try {
      const result = await fireShotAction(x, y);
      if (result) {
        addShotToLog("me", x, y, "pending", getTxLink(result), undefined, hitsBeforeFire);
        toast.success(`Shot fired at (${x}, ${y})! Waiting for opponent to respond...`);
      }
    } catch (err) {
      console.error("Fire shot failed:", err);
      toast.error("Failed to fire shot: " + err.message);
    } finally {
      setPendingAction(false);
    }
  };

  /**
   * Request a sonar scan.
   */
  const handleSonarScan = async (region) => {
    if (!isMyTurn || gameOver || pendingAction) return;

    setPendingAction(true);
    try {
      const result = await requestSonarAction(region.x1, region.y1, region.x2, region.y2);
      if (result) {
        addShotToLog("me", region.x1, region.y1, "sonar-pending", getTxLink(result));
        toast.success("Sonar scan requested! Waiting for opponent to respond...");
      }
      deactivateSonar();
      clearSonarSelection();
    } catch (err) {
      console.error("Sonar scan failed:", err);
      toast.error("Failed to request sonar: " + err.message);
    } finally {
      setPendingAction(false);
    }
  };

  /**
   * Sonar cell selection: two clicks define a rectangular region (max 3×3).
   * First click sets the start corner; second click sets the end corner,
   * clamped so the region is at most 3 cells wide and tall.
   */
  const clearSonarSelection = useCallback(() => {
    setSonarStartCell(null);
    setSonarEndCell(null);
  }, []);

  const handleSonarCellClick = useCallback((x, y) => {
    if (!isMyTurn || gameOver || pendingAction) return;
    if (!sonarStartCell) {
      // First click — set start corner
      setSonarStartCell({ x, y });
      setSonarEndCell(null);
    } else {
      // Second click — set end corner, clamped to 3×3
      const x1 = Math.min(sonarStartCell.x, x);
      const y1 = Math.min(sonarStartCell.y, y);
      let x2 = Math.max(sonarStartCell.x, x);
      let y2 = Math.max(sonarStartCell.y, y);
      // Clamp to 3×3
      if (x2 - x1 > 2) x2 = x1 + 2;
      if (y2 - y1 > 2) y2 = y1 + 2;
      // Ensure within board bounds
      if (x2 > 7) { x2 = 7; }
      if (y2 > 7) { y2 = 7; }
      setSonarStartCell({ x: x1, y: y1 });
      setSonarEndCell({ x: x2, y: y2 });
    }
  }, [isMyTurn, gameOver, pendingAction, sonarStartCell]);

  // Update local tracking board when shots are resolved
  const updateTrackingForIncoming = (x, y, result) => {
    // This is for when opponent fires at OUR board — we don't update tracking
    // (tracking is for what WE see of opponent's board)
  };

  // Track previous game state to detect transitions
  const prevGameStateRef = useRef(null);

  // Resolve pending shots/sonars on the ATTACKER's side when the defender responds.
  // Detect has_pending_shot going from true→false and determine hit/miss from hit counts.
  useEffect(() => {
    if (!gameState) return;
    const prev = prevGameStateRef.current;
    prevGameStateRef.current = gameState;

    // On first load after refresh: resolve any stale "pending" entries.
    // If the contract says no pending shot but our log has a "pending", the
    // opponent already responded while we were away. We can't determine
    // hit vs miss without the previous state, so we infer from the contract's
    // hit counts vs how many resolved hits we already have in the log.
    if (!prev) {
      setShotLog((prevLog) => {
        const hasPending = prevLog.some(
          (s) => s.player === publicKey && (s.result === "pending" || s.result === "sonar-pending")
        );
        if (!hasPending) return prevLog;

        const updated = [...prevLog];
        // Count how many of our shots are already resolved as "hit"
        const resolvedHits = updated.filter(
          (s) => s.player === publicKey && s.result === "hit"
        ).length;
        // My total hits scored from contract
        const contractHits = isPlayer1
          ? (gameState.player2_hits_taken || 0)
          : (gameState.player1_hits_taken || 0);

        // Resolve stale pending shots
        if (!gameState.has_pending_shot) {
          for (let i = updated.length - 1; i >= 0; i--) {
            if (updated[i].result === "pending" && updated[i].player === publicKey) {
              // Use hitsAtFire snapshot if available, else fall back to counting resolved hits
              const hitsBeforeFire = updated[i].hitsAtFire;
              const wasHit = hitsBeforeFire != null
                ? contractHits > hitsBeforeFire
                : contractHits > resolvedHits;
              updated[i] = { ...updated[i], result: wasHit ? "hit" : "miss" };
              const { x, y } = updated[i];
              setTrackingBoard((board) => {
                const newBoard = board.map((row) => [...row]);
                if (y < 8 && x < 8) newBoard[y][x] = wasHit ? "hit" : "miss";
                return newBoard;
              });
              break;
            }
          }
        }

        // Resolve stale pending sonars
        if (!gameState.has_pending_sonar) {
          for (let i = updated.length - 1; i >= 0; i--) {
            if (updated[i].result === "sonar-pending" && updated[i].player === publicKey) {
              const sonarCount = gameState.last_sonar_result ?? updated[i].sonar_count;
              updated[i] = { ...updated[i], result: "sonar", sonar_count: sonarCount };
              break;
            }
          }
        }

        return updated;
      });
      return;
    }

    // --- Resolve pending SHOT ---
    // has_pending_shot was true, now false → defender responded
    if (prev.has_pending_shot && !gameState.has_pending_shot) {
      // Determine hit vs miss using the hitsAtFire snapshot stored in the log entry
      const curOpponentHits = isPlayer1
        ? (gameState.player2_hits_taken || 0)
        : (gameState.player1_hits_taken || 0);
      const prevOpponentHits = isPlayer1
        ? (prev.player2_hits_taken || 0)
        : (prev.player1_hits_taken || 0);
      // Fallback: if hitsAtFire isn't stored, use prev state diff
      const hitCountIncreased = curOpponentHits > prevOpponentHits;

      // Update the last "pending" entry in the shot log
      let resolvedAsHit = hitCountIncreased; // default for toast
      setShotLog((prevLog) => {
        const updated = [...prevLog];
        // Find the last entry with result="pending" from "me"
        for (let i = updated.length - 1; i >= 0; i--) {
          if (updated[i].result === "pending" && updated[i].player === publicKey) {
            // Compare current hit count to snapshot taken when shot was fired
            const hitsBeforeFire = updated[i].hitsAtFire;
            const wasHit = hitsBeforeFire != null
              ? curOpponentHits > hitsBeforeFire
              : hitCountIncreased;
            resolvedAsHit = wasHit;
            updated[i] = { ...updated[i], result: wasHit ? "hit" : "miss" };
            // Update tracking board
            const { x, y } = updated[i];
            setTrackingBoard((board) => {
              const newBoard = board.map((row) => [...row]);
              if (y < 8 && x < 8) {
                newBoard[y][x] = wasHit ? "hit" : "miss";
              }
              return newBoard;
            });
            break;
          }
        }
        return updated;
      });

      const resolvedMsg = resolvedAsHit ? "Hit! 💥" : "Miss 🌊";
      toast.info(`Opponent responded: ${resolvedMsg}`);
    }

    // --- Resolve pending SONAR ---
    if (prev.has_pending_sonar && !gameState.has_pending_sonar) {
      // Sonar resolved — update the log entry with the count from contract state
      const sonarCount = gameState.last_sonar_result ?? null;
      setShotLog((prevLog) => {
        const updated = [...prevLog];
        for (let i = updated.length - 1; i >= 0; i--) {
          if (updated[i].result === "sonar-pending" && updated[i].player === publicKey) {
            updated[i] = { ...updated[i], result: "sonar", sonar_count: sonarCount };
            break;
          }
        }
        return updated;
      });
      toast.info(`Sonar scan result: ${sonarCount != null ? sonarCount + " ship cells detected" : "received!"}`);
    }
  }, [gameState, isPlayer1, isPlayer2, publicKey]);

  const addShotToLog = (who, x, y, result, txLink, sonarCount, hitsAtFire) => {
    setShotLog((prev) => [
      ...prev,
      {
        id: `${who}-${Date.now()}`,
        player: who === "me" ? publicKey : "opponent",
        x,
        y,
        result,
        proof_tx: txLink,
        sonar_count: sonarCount,
        hitsAtFire, // opponent's hit count when this shot was fired (for resolving pending)
      },
    ]);
  };

  // Build display board for own ships + incoming fire
  const buildOwnDisplay = () => {
    if (!localBoard?.board) return createEmptyBoard();
    const display = localBoard.board.map((row) => [...row]);
    // Mark incoming hits from shot log
    shotLog
      .filter((s) => s.player !== publicKey)
      .forEach((shot) => {
        if (shot.result === "hit" && shot.y < 8 && shot.x < 8) {
          display[shot.y][shot.x] = "hit";
        }
        if (shot.result === "miss" && shot.y < 8 && shot.x < 8) {
          display[shot.y][shot.x] = "miss";
        }
      });
    return display;
  };

  // Loading / not connected states
  if (!connected) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center">
          <AlertCircle className="w-10 h-10 text-yellow-400 mx-auto mb-4" />
          <h2 className="text-lg font-bold text-white mb-2">Wallet Not Connected</h2>
          <p className="text-sm text-slate-400 mb-4">Connect your wallet to join the battle.</p>
          <Button
            onClick={() => (window.location.href = createPageUrl("Lobby"))}
            className="bg-cyan-500/20 text-cyan-300 border border-cyan-500/20"
            variant="outline"
          >
            Go to Lobby
          </Button>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center">
          <Loader2 className="w-8 h-8 text-cyan-400 animate-spin mx-auto mb-4" />
          <p className="text-sm text-slate-400">Loading game state...</p>
        </div>
      </div>
    );
  }

  // Game over screen
  if (gameOver) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <motion.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="text-center max-w-md mx-auto"
        >
          <div className="w-24 h-24 rounded-3xl bg-gradient-to-br from-yellow-400/20 to-orange-400/20 border border-yellow-500/30 flex items-center justify-center mx-auto mb-6">
            <Trophy className="w-12 h-12 text-yellow-400" />
          </div>
          <h1 className="text-3xl font-extrabold text-white mb-2">
            {winner === "me" ? "Victory!" : "Defeat"}
          </h1>
          <p className="text-slate-400 mb-2">
            {winner === "me"
              ? "You sank the entire fleet!"
              : "Your fleet was sunk!"}
          </p>
          <p className="text-xs text-slate-500 mb-8">
            Your hits: {myHits}/{TOTAL_SHIP_CELLS} · Opponent hits:{" "}
            {opponentHits}/{TOTAL_SHIP_CELLS}
          </p>
          <div className="flex gap-3 justify-center mt-6">
            <Button
              onClick={() =>
                (window.location.href = createPageUrl("Lobby"))
              }
              className="bg-gradient-to-r from-cyan-500 to-blue-600 text-white"
            >
              Back to Lobby
            </Button>
            <Button
              variant="outline"
              className="border-cyan-500/20 text-cyan-300"
              onClick={() =>
                (window.location.href = createPageUrl(
                  `ProofLog?session=${sessionId}`
                ))
              }
            >
              <Shield className="w-4 h-4 mr-1.5" />
              View Proofs
            </Button>
          </div>
        </motion.div>
      </div>
    );
  }

  const activeSonarRegion =
    sonarRegions.length > 0 ? sonarRegions[sonarRegions.length - 1] : null;

  // Map proofStatus to modal
  const getModalState = () => {
    if (!proofStatus) return { open: false, status: "generating" };
    const statusMap = {
      generating: "generating",
      proving: "generating",
      submitting: "submitting",
      confirmed: "verified",
      verified: "verified",
      error: "error",
    };
    return {
      open: true,
      status: statusMap[proofStatus.status] || "generating",
      type: proofStatus.type || "action",
      txLink: proofStatus.explorerUrl || null,
    };
  };

  const modalState = getModalState();

  return (
    <div className="min-h-screen p-4 md:p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-cyan-500/50 font-medium mb-1">
            <Crosshair className="w-3 h-3" />
            Battle · #{sessionId}
          </div>
          <div className="flex items-center justify-between">
            <h1 className="text-xl md:text-2xl font-bold text-white">
              Battle Station
            </h1>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-cyan-400 font-mono">
                {myHits}/{TOTAL_SHIP_CELLS}
              </span>
              <span className="text-slate-600">vs</span>
              <span className="text-orange-400 font-mono">
                {opponentHits}/{TOTAL_SHIP_CELLS}
              </span>
            </div>
          </div>
        </div>

        {/* Pending action indicator */}
        {pendingAction && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="bg-cyan-500/5 border border-cyan-500/15 rounded-xl p-3 mb-4 flex items-center gap-2"
          >
            <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />
            <span className="text-xs text-cyan-300">
              {proofStatus?.status === "proving" || proofStatus?.status === "generating"
                ? "Generating ZK proof..."
                : proofStatus?.status === "submitting"
                ? "Submitting to Stellar..."
                : "Processing..."}
            </span>
          </motion.div>
        )}

        {/* Turn indicator */}
        <div className="mb-4">
          <TurnIndicator
            isYourTurn={isMyTurn && !pendingAction}
            player1={player1Addr}
            player2={player2Addr}
            currentPlayer={gameState?.current_turn || ""}
            turnNumber={turnNumber}
          />
        </div>

        {/* Main battle area */}
        <div className="grid lg:grid-cols-[1fr_1fr_280px] gap-4">
          {/* Your board */}
          <BattleGrid
            title="Your Fleet"
            subtitle="Incoming fire shown here"
            board={buildOwnDisplay()}
            isOwnBoard
            isSelectable={false}
            onCellClick={() => {}}
            onCellHover={() => {}}
            onCellLeave={() => {}}
            onDragOver={() => {}}
            onDrop={() => {}}
            className=""
          />

          {/* Opponent's board */}
          <div>
            <BattleGrid
              title="Enemy Waters"
              subtitle={
                isMyTurn && !pendingAction
                  ? actionMode === "sonar"
                    ? sonarStartCell
                      ? "Click second cell to complete region"
                      : "Click first cell to start sonar region"
                    : "Click to fire"
                  : pendingAction
                  ? "Processing..."
                  : "Waiting for opponent"
              }
              board={trackingBoard}
              isSelectable={isMyTurn && (actionMode === "fire" || actionMode === "sonar") && !pendingAction}
              sonarRegion={
                sonarStartCell && sonarEndCell
                  ? {
                      x1: Math.min(sonarStartCell.x, sonarEndCell.x),
                      y1: Math.min(sonarStartCell.y, sonarEndCell.y),
                      x2: Math.max(sonarStartCell.x, sonarEndCell.x),
                      y2: Math.max(sonarStartCell.y, sonarEndCell.y),
                    }
                  : sonarStartCell
                  ? { x1: sonarStartCell.x, y1: sonarStartCell.y, x2: sonarStartCell.x, y2: sonarStartCell.y }
                  : activeSonarRegion
              }
              onCellClick={
                isMyTurn && !pendingAction
                  ? actionMode === "fire"
                    ? handleFireShot
                    : actionMode === "sonar"
                    ? handleSonarCellClick
                    : () => {}
                  : () => {}
              }
              onCellHover={(x, y) =>
                isMyTurn && !pendingAction && setHoverCell({ x, y })
              }
              onCellLeave={() => setHoverCell(null)}
              onDragOver={() => {}}
              onDrop={() => {}}
              hoverCell={
                isMyTurn && (actionMode === "fire" || actionMode === "sonar") && !pendingAction
                  ? hoverCell
                  : null
              }
              className=""
            />

            {/* Action buttons */}
            <div className="flex gap-2 mt-3">
              <Button
                onClick={() => {
                  setActionMode("fire");
                  deactivateSonar();
                  clearSonarSelection();
                }}
                className={`flex-1 h-10 text-xs font-medium ${
                  actionMode === "fire"
                    ? "bg-red-500/20 text-red-300 border border-red-500/30"
                    : "bg-white/5 text-slate-400 border border-transparent"
                }`}
                variant="outline"
                disabled={!isMyTurn || pendingAction}
              >
                <Crosshair className="w-3.5 h-3.5 mr-1.5" />
                Fire Shot
              </Button>
              <Button
                onClick={() => {
                  setActionMode("sonar");
                  activateSonar();
                }}
                className={`flex-1 h-10 text-xs font-medium ${
                  actionMode === "sonar"
                    ? "bg-yellow-500/20 text-yellow-300 border border-yellow-500/30"
                    : "bg-white/5 text-slate-400 border border-transparent"
                }`}
                variant="outline"
                disabled={!isMyTurn || pendingAction}
              >
                <Radar className="w-3.5 h-3.5 mr-1.5" />
                Sonar Scan
              </Button>
            </div>

            {/* Sonar overlay */}
            <SonarOverlay
              isActive={sonarActive && isMyTurn && !pendingAction}
              onScan={handleSonarScan}
              onCancel={deactivateSonar}
              sonarResult={sonarResult}
              startCell={sonarStartCell}
              endCell={sonarEndCell}
              onClearSelection={clearSonarSelection}
            />

            {/* ZK tooltip */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1 }}
              className="bg-cyan-500/5 border border-cyan-500/10 rounded-lg p-2.5 mt-3"
            >
              <div className="flex items-start gap-2">
                <Info className="w-3.5 h-3.5 text-cyan-400 mt-0.5 shrink-0" />
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  Every hit/miss is verified with a ZK proof — proving the result
                  without revealing the board layout. Sonar scans are also proven
                  to return truthful ship counts.
                </p>
              </div>
            </motion.div>
          </div>

          {/* Sidebar */}
          <div className="space-y-4">
            <ShotHistory
              shots={shotLog}
              currentPlayer={publicKey}
            />

            <Button
              variant="outline"
              size="sm"
              className="w-full border-cyan-500/20 text-cyan-400 text-xs"
              onClick={() =>
                (window.location.href = createPageUrl(
                  `ProofLog?session=${sessionId}`
                ))
              }
            >
              <Shield className="w-3.5 h-3.5 mr-1.5" />
              View All Proofs
            </Button>

            {!isOnChain && (
              <div className="bg-yellow-500/5 border border-yellow-500/15 rounded-lg p-3">
                <p className="text-[10px] text-yellow-400">
                  ⚠️ Running in offline mode. Deploy the contract and set
                  VITE_PHANTOM_FLEET_CONTRACT to enable on-chain gameplay.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      <ProofStatusModal
        isOpen={
          modalState.open &&
          (modalState.status === "verified" || modalState.status === "error")
        }
        status={modalState.status}
        proofType={modalState.type}
        txLink={modalState.txLink}
        onClose={clearProofStatus}
      />
    </div>
  );
}