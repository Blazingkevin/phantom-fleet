import React, { useState, useEffect, useCallback } from "react";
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
  useEffect(() => {
    if (!gameState || !localBoard || pendingAction) return;

    if (gameState.has_pending_shot && !isMyTurn) {
      // The opponent fired at us, we need to respond
      // In the contract, when there's a pending shot, it's the defender's turn
      // to respond. If isMyTurn is false when pending shot exists, we are the defender.
    }

    // Actually: when has_pending_shot is true and current_turn === our address,
    // that means WE need to respond to the shot.
    if (gameState.has_pending_shot && isMyTurn && localBoard) {
      handleAutoRespondShot();
    }

    if (gameState.has_pending_sonar && isMyTurn && localBoard) {
      handleAutoRespondSonar();
    }
  }, [gameState?.has_pending_shot, gameState?.has_pending_sonar, isMyTurn, localBoard]);

  const getTxLink = (result) => {
    if (!result) return null;
    return result.explorerUrl || (result.hash ? `https://stellar.expert/explorer/testnet/tx/${result.hash}` : null);
  };

  /**
   * Auto-respond to an incoming shot with a ZK hit/miss proof.
   */
  const handleAutoRespondShot = async () => {
    if (pendingAction) return;
    setPendingAction(true);

    try {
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
        toast.error("No pending shot found on contract");
      }
    } catch (err) {
      console.error("Auto-respond shot failed:", err);
      toast.error("Failed to respond to shot: " + err.message);
    } finally {
      setPendingAction(false);
    }
  };

  /**
   * Auto-respond to an incoming sonar scan with a ZK proof.
   */
  const handleAutoRespondSonar = async () => {
    if (pendingAction) return;
    setPendingAction(true);

    try {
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
    }
  };

  /**
   * Fire a shot at coordinates (x, y).
   */
  const handleFireShot = async (x, y) => {
    if (!isMyTurn || gameOver || actionMode !== "fire" || pendingAction) return;
    if (trackingBoard[y][x] !== "water") return;

    setPendingAction(true);
    try {
      const result = await fireShotAction(x, y);
      if (result) {
        addShotToLog("me", x, y, "pending", getTxLink(result));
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
    } catch (err) {
      console.error("Sonar scan failed:", err);
      toast.error("Failed to request sonar: " + err.message);
    } finally {
      setPendingAction(false);
    }
  };

  // Update local tracking board when shots are resolved
  const updateTrackingForIncoming = (x, y, result) => {
    // This is for when opponent fires at OUR board — we don't update tracking
    // (tracking is for what WE see of opponent's board)
  };

  // Update tracking after opponent responds to our shot
  useEffect(() => {
    // Poll for shot responses — when has_pending_shot goes from true to false,
    // the opponent responded. We'd need the result from contract events.
    // For simplicity, we rely on the contract state polling.
  }, [gameState]);

  const addShotToLog = (who, x, y, result, txLink, sonarCount) => {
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
                  ? "Click to fire"
                  : pendingAction
                  ? "Processing..."
                  : "Waiting for opponent"
              }
              board={trackingBoard}
              isSelectable={isMyTurn && actionMode === "fire" && !pendingAction}
              sonarRegion={activeSonarRegion}
              onCellClick={
                isMyTurn && actionMode === "fire" && !pendingAction
                  ? handleFireShot
                  : () => {}
              }
              onCellHover={(x, y) =>
                isMyTurn && !pendingAction && setHoverCell({ x, y })
              }
              onCellLeave={() => setHoverCell(null)}
              onDragOver={() => {}}
              onDrop={() => {}}
              hoverCell={
                isMyTurn && actionMode === "fire" && !pendingAction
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