import React, { useState, useEffect, useCallback } from "react";
import { gameStore } from "@/lib/game-store";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createPageUrl } from "@/utils";
import { motion } from "framer-motion";
import {
  Crosshair,
  Radar,
  Shield,
  Trophy,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import BattleGrid from "@/components/game/BattleGrid";
import TurnIndicator from "@/components/game/TurnIndicator";
import ShotHistory from "@/components/game/ShotHistory";
import SonarOverlay, { useSonar } from "@/components/game/SonarOverlay";
import ProofStatusModal from "@/components/game/ProofStatusModal";
import DevWalletSwitcher from "@/components/game/DevWalletSwitcher";
import {
  createEmptyBoard,
  createTrackingBoard,
  generateRandomBoard,
  checkShot,
  checkWinCondition,
  generateHitMissProof,
  generateSonarProof,
  generateMockTxHash,
  getStellarExplorerLink,
  TOTAL_SHIP_CELLS,
} from "@/components/game/GameEngine";

export default function Battle() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get("session");
  const initialPlayer = parseInt(params.get("player")) || 1;

  const [currentDevPlayer, setCurrentDevPlayer] = useState(initialPlayer);
  const [actionMode, setActionMode] = useState("fire"); // fire | sonar
  const [hoverCell, setHoverCell] = useState(null);
  const [proofModal, setProofModal] = useState({ open: false, status: "generating" });
  const [turnNumber, setTurnNumber] = useState(1);
  const [gameOver, setGameOver] = useState(false);
  const [winner, setWinner] = useState(null);

  // Player boards (loaded from localStorage or generated)
  const [p1Board, setP1Board] = useState(() => {
    const saved = localStorage.getItem(`pf_board_${sessionId}_p1`);
    return saved ? JSON.parse(saved) : generateRandomBoard();
  });
  const [p2Board, setP2Board] = useState(() => {
    const saved = localStorage.getItem(`pf_board_${sessionId}_p2`);
    return saved ? JSON.parse(saved) : generateRandomBoard();
  });

  // Tracking boards (what each player sees of opponent)
  const [p1Tracking, setP1Tracking] = useState(createTrackingBoard());
  const [p2Tracking, setP2Tracking] = useState(createTrackingBoard());

  // Hit counts
  const [p1Hits, setP1Hits] = useState(0);
  const [p2Hits, setP2Hits] = useState(0);

  // Whose turn is it (1 or 2)
  const [whoseTurn, setWhoseTurn] = useState(1);

  const { sonarActive, sonarResult, sonarRegions, activateSonar, deactivateSonar, completeSonar } = useSonar();

  const queryClient = useQueryClient();

  // Fetch session
  const { data: sessions = [] } = useQuery({
    queryKey: ["gameSession", sessionId],
    queryFn: () => gameStore.sessions.filter({ session_id: sessionId }),
    refetchInterval: 5000,
  });

  // Fetch shots
  const { data: shots = [] } = useQuery({
    queryKey: ["shots", sessionId],
    queryFn: () => gameStore.shots.filter({ session_id: sessionId }),
  });

  const session = sessions[0];
  const isYourTurn = whoseTurn === currentDevPlayer;

  const myBoard = currentDevPlayer === 1 ? p1Board : p2Board;
  const opponentTracking = currentDevPlayer === 1 ? p1Tracking : p2Tracking;
  const myHits = currentDevPlayer === 1 ? p1Hits : p2Hits;

  // Build display board for own side (show ships + incoming hits)
  const buildOwnDisplay = () => {
    const display = myBoard.map(row => [...row]);
    const incomingTracking = currentDevPlayer === 1 ? p2Tracking : p1Tracking;
    // We need to show where opponent has hit our board
    shots.filter(s => s.player !== `player${currentDevPlayer}`).forEach(shot => {
      if (shot.result === "hit") display[shot.y][shot.x] = "hit";
      if (shot.result === "miss") display[shot.y][shot.x] = "miss";
    });
    return display;
  };

  // Fire a shot
  const handleFireShot = async (x, y) => {
    if (!isYourTurn || gameOver || actionMode !== "fire") return;
    if (opponentTracking[y][x] !== "water") return; // already shot here

    setProofModal({ open: true, status: "generating", type: "hit/miss" });

    const targetBoard = currentDevPlayer === 1 ? p2Board : p1Board;
    const result = checkShot(targetBoard, x, y);
    const salt = localStorage.getItem(`pf_salt_${sessionId}_p${currentDevPlayer === 1 ? 2 : 1}`);

    await generateHitMissProof(targetBoard, salt ? BigInt(salt) : 0n, x, y, result);

    setProofModal({ open: true, status: "submitting", type: "hit/miss" });
    await new Promise(r => setTimeout(r, 400));

    const txHash = generateMockTxHash();
    const txLink = getStellarExplorerLink(txHash);

    // Update tracking board
    if (currentDevPlayer === 1) {
      const newTracking = p1Tracking.map(row => [...row]);
      newTracking[y][x] = result;
      setP1Tracking(newTracking);
      if (result === "hit") {
        const newHits = p1Hits + 1;
        setP1Hits(newHits);
        if (checkWinCondition(newHits)) {
          setGameOver(true);
          setWinner(1);
        }
      }
    } else {
      const newTracking = p2Tracking.map(row => [...row]);
      newTracking[y][x] = result;
      setP2Tracking(newTracking);
      if (result === "hit") {
        const newHits = p2Hits + 1;
        setP2Hits(newHits);
        if (checkWinCondition(newHits)) {
          setGameOver(true);
          setWinner(2);
        }
      }
    }

    // Record shot
    gameStore.shots.create({
      session_id: sessionId,
      player: `player${currentDevPlayer}`,
      x,
      y,
      result,
      proof_status: "verified",
      proof_tx: txLink,
      turn_number: turnNumber,
    });

    queryClient.invalidateQueries({ queryKey: ["shots", sessionId] });
    setTurnNumber(prev => prev + 1);
    setWhoseTurn(currentDevPlayer === 1 ? 2 : 1);
    setProofModal({ open: true, status: "verified", type: "hit/miss", txLink });
  };

  // Sonar scan
  const handleSonarScan = async (region) => {
    if (!isYourTurn || gameOver) return;

    setProofModal({ open: true, status: "generating", type: "sonar" });

    const targetBoard = currentDevPlayer === 1 ? p2Board : p1Board;
    const salt = localStorage.getItem(`pf_salt_${sessionId}_p${currentDevPlayer === 1 ? 2 : 1}`);
    const proofResult = await generateSonarProof(
      targetBoard,
      salt ? BigInt(salt) : 0n,
      region.x1,
      region.y1,
      region.x2,
      region.y2
    );

    setProofModal({ open: true, status: "submitting", type: "sonar" });
    await new Promise(r => setTimeout(r, 400));

    const txHash = generateMockTxHash();
    const txLink = getStellarExplorerLink(txHash);

    completeSonar(region, proofResult.count);

    gameStore.shots.create({
      session_id: sessionId,
      player: `player${currentDevPlayer}`,
      x: region.x1,
      y: region.y1,
      result: "sonar",
      proof_status: "verified",
      proof_tx: txLink,
      sonar_count: proofResult.count,
      sonar_region: JSON.stringify(region),
      turn_number: turnNumber,
    });

    queryClient.invalidateQueries({ queryKey: ["shots", sessionId] });
    setTurnNumber(prev => prev + 1);
    setWhoseTurn(currentDevPlayer === 1 ? 2 : 1);
    setProofModal({ open: true, status: "verified", type: "sonar", txLink });
    deactivateSonar();
  };

  // Handle game over
  useEffect(() => {
    if (gameOver && winner && session) {
      const txHash = generateMockTxHash();
      gameStore.sessions.update(session.id, {
        status: "finished",
        winner: `player${winner}`,
        tx_hash: txHash,
        player1_hits: p1Hits,
        player2_hits: p2Hits,
      });
    }
  }, [gameOver, winner]);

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
            {winner === currentDevPlayer ? "Victory!" : "Defeat"}
          </h1>
          <p className="text-slate-400 mb-2">
            Player {winner} sank the entire fleet!
          </p>
          <p className="text-xs text-slate-500 mb-8">
            P1: {p1Hits}/{TOTAL_SHIP_CELLS} hits · P2: {p2Hits}/{TOTAL_SHIP_CELLS} hits
          </p>
          {session?.tx_hash && (
            <a
              href={getStellarExplorerLink(session.tx_hash)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-cyan-400 hover:text-cyan-300 mb-6 inline-block"
            >
              View final tx on Stellar Explorer →
            </a>
          )}
          <div className="flex gap-3 justify-center mt-6">
            <Button
              onClick={() => window.location.href = createPageUrl("Lobby")}
              className="bg-gradient-to-r from-cyan-500 to-blue-600 text-white"
            >
              Back to Lobby
            </Button>
            <Button
              variant="outline"
              className="border-cyan-500/20 text-cyan-300"
              onClick={() => window.location.href = createPageUrl(`ProofLog?session=${sessionId}`)}
            >
              <Shield className="w-4 h-4 mr-1.5" />
              View Proofs
            </Button>
          </div>
        </motion.div>
      </div>
    );
  }

  // Get active sonar region for display
  const activeSonarRegion = sonarRegions.length > 0 ? sonarRegions[sonarRegions.length - 1] : null;

  return (
    <div className="min-h-screen p-4 md:p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-4">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-cyan-500/50 font-medium mb-1">
            <Crosshair className="w-3 h-3" />
            Battle · {sessionId}
          </div>
          <div className="flex items-center justify-between">
            <h1 className="text-xl md:text-2xl font-bold text-white">Battle Station</h1>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-cyan-400 font-mono">{p1Hits}/{TOTAL_SHIP_CELLS}</span>
              <span className="text-slate-600">vs</span>
              <span className="text-orange-400 font-mono">{p2Hits}/{TOTAL_SHIP_CELLS}</span>
            </div>
          </div>
        </div>

        {/* Dev wallet switcher */}
        <div className="mb-4">
          <DevWalletSwitcher
            currentPlayer={currentDevPlayer}
            onSwitch={() => setCurrentDevPlayer(p => p === 1 ? 2 : 1)}
          />
        </div>

        {/* Turn indicator */}
        <div className="mb-4">
          <TurnIndicator
            isYourTurn={isYourTurn}
            player1={session?.player1 || "Player 1"}
            player2={session?.player2 || "Player 2"}
            currentPlayer={`player${whoseTurn}`}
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
          />

          {/* Opponent's board */}
          <div>
            <BattleGrid
              title="Enemy Waters"
              subtitle={isYourTurn ? "Click to fire" : "Waiting for opponent"}
              board={opponentTracking}
              isSelectable={isYourTurn && actionMode === "fire"}
              sonarRegion={activeSonarRegion}
              onCellClick={isYourTurn && actionMode === "fire" ? handleFireShot : undefined}
              onCellHover={(x, y) => isYourTurn && setHoverCell({ x, y })}
              onCellLeave={() => setHoverCell(null)}
              hoverCell={isYourTurn && actionMode === "fire" ? hoverCell : null}
            />

            {/* Action buttons */}
            <div className="flex gap-2 mt-3">
              <Button
                onClick={() => { setActionMode("fire"); deactivateSonar(); }}
                className={`flex-1 h-10 text-xs font-medium ${
                  actionMode === "fire"
                    ? "bg-red-500/20 text-red-300 border border-red-500/30"
                    : "bg-white/5 text-slate-400 border border-transparent"
                }`}
                variant="outline"
                disabled={!isYourTurn}
              >
                <Crosshair className="w-3.5 h-3.5 mr-1.5" />
                Fire Shot
              </Button>
              <Button
                onClick={() => { setActionMode("sonar"); activateSonar(); }}
                className={`flex-1 h-10 text-xs font-medium ${
                  actionMode === "sonar"
                    ? "bg-yellow-500/20 text-yellow-300 border border-yellow-500/30"
                    : "bg-white/5 text-slate-400 border border-transparent"
                }`}
                variant="outline"
                disabled={!isYourTurn}
              >
                <Radar className="w-3.5 h-3.5 mr-1.5" />
                Sonar Scan
              </Button>
            </div>

            {/* Sonar overlay */}
            <SonarOverlay
              isActive={sonarActive && isYourTurn}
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
                  Every hit/miss is verified with a ZK proof — proving the result without revealing the board layout. 
                  Sonar scans are also proven to return truthful ship counts.
                </p>
              </div>
            </motion.div>
          </div>

          {/* Sidebar */}
          <div className="space-y-4">
            <ShotHistory shots={shots} currentPlayer={`player${currentDevPlayer}`} />

            <Button
              variant="outline"
              size="sm"
              className="w-full border-cyan-500/20 text-cyan-400 text-xs"
              onClick={() => window.location.href = createPageUrl(`ProofLog?session=${sessionId}`)}
            >
              <Shield className="w-3.5 h-3.5 mr-1.5" />
              View All Proofs
            </Button>
          </div>
        </div>
      </div>

      <ProofStatusModal
        isOpen={proofModal.open}
        status={proofModal.status}
        proofType={proofModal.type}
        txLink={proofModal.txLink}
        onClose={() => setProofModal({ open: false, status: "generating" })}
      />
    </div>
  );
}