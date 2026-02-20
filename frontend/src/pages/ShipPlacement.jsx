import React, { useState, useCallback } from "react";
import { gameStore } from "@/lib/game-store";
import { createPageUrl } from "@/utils";
import { motion } from "framer-motion";
import { Shield, RotateCw, Anchor, AlertCircle, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import BattleGrid from "@/components/game/BattleGrid";
import ShipPalette, { SHIPS } from "@/components/game/ShipPalette";
import ProofStatusModal from "@/components/game/ProofStatusModal";
import {
  createEmptyBoard,
  canPlaceShip,
  placeShip,
  getShipPositions,
  isBoardComplete,
  encodeBoardFlat,
  computeBoardHash,
  generateBoardValidityProof,
  generateMockTxHash,
  getStellarExplorerLink,
} from "@/components/game/GameEngine";

export default function ShipPlacement() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get("session");
  const playerNum = params.get("player") || "1";

  const [board, setBoard] = useState(createEmptyBoard());
  const [placedShips, setPlacedShips] = useState([]);
  const [shipPositions, setShipPositions] = useState({}); // { shipId: [{x,y},...] }
  const [selectedShip, setSelectedShip] = useState(null);
  const [orientation, setOrientation] = useState("horizontal");
  const [hoverCell, setHoverCell] = useState(null);
  const [hoverValid, setHoverValid] = useState(false);
  const [proofModal, setProofModal] = useState({ open: false, status: "generating" });
  const [error, setError] = useState(null);

  const getSelectedShipSize = useCallback(() => {
    const ship = SHIPS.find(s => s.id === selectedShip);
    return ship?.size || 0;
  }, [selectedShip]);

  const handleCellClick = (x, y) => {
    if (!selectedShip) return;
    const size = getSelectedShipSize();
    if (!canPlaceShip(board, x, y, size, orientation)) {
      setError("Invalid placement — ships cannot overlap or go out of bounds.");
      setTimeout(() => setError(null), 2000);
      return;
    }
    const newBoard = placeShip(board, x, y, size, orientation);
    const positions = getShipPositions(x, y, size, orientation);
    setBoard(newBoard);
    setPlacedShips(prev => [...prev, selectedShip]);
    setShipPositions(prev => ({ ...prev, [selectedShip]: positions }));
    setSelectedShip(null);
    setError(null);
  };

  const handleDrop = (x, y, e) => {
    const shipId = e.dataTransfer.getData("shipId");
    const shipSize = parseInt(e.dataTransfer.getData("shipSize"));
    if (!shipId || placedShips.includes(shipId)) return;
    if (!canPlaceShip(board, x, y, shipSize, orientation)) {
      setError("Invalid placement.");
      setTimeout(() => setError(null), 2000);
      return;
    }
    const newBoard = placeShip(board, x, y, shipSize, orientation);
    const positions = getShipPositions(x, y, shipSize, orientation);
    setBoard(newBoard);
    setPlacedShips(prev => [...prev, shipId]);
    setShipPositions(prev => ({ ...prev, [shipId]: positions }));
    setSelectedShip(null);
    setError(null);
  };

  const handleCellHover = (x, y) => {
    if (!selectedShip) return;
    const size = getSelectedShipSize();
    const valid = canPlaceShip(board, x, y, size, orientation);
    setHoverCell({ x, y });
    setHoverValid(valid);
  };

  const handleCellLeave = () => {
    setHoverCell(null);
    setHoverValid(false);
  };

  const handleReset = () => {
    setBoard(createEmptyBoard());
    setPlacedShips([]);
    setShipPositions({});
    setSelectedShip(null);
    setError(null);
  };

  const handleCommitBoard = async () => {
    if (!isBoardComplete(board)) {
      setError("Place all 5 ships before committing.");
      return;
    }

    setProofModal({ open: true, status: "generating", type: "board validity" });

    const flatBoard = encodeBoardFlat(board);
    const salt = BigInt(Math.floor(Math.random() * 2 ** 48));
    const proofResult = await generateBoardValidityProof(board, salt);

    setProofModal({ open: true, status: "submitting", type: "board validity" });

    // Simulate on-chain submission
    await new Promise(r => setTimeout(r, 600));
    const txHash = generateMockTxHash();
    const txLink = getStellarExplorerLink(txHash);

    // Store board locally (never sent to server)
    localStorage.setItem(`pf_board_${sessionId}_p${playerNum}`, JSON.stringify(board));
    localStorage.setItem(`pf_salt_${sessionId}_p${playerNum}`, salt.toString());

    // Update game session
    const sessions = gameStore.sessions.filter({ session_id: sessionId });
    if (sessions.length > 0) {
      const session = sessions[0];
      const updateData = playerNum === "1"
        ? { player1_committed: true, player1_board_hash: proofResult.hash }
        : { player2_committed: true, player2_board_hash: proofResult.hash };

      // If both committed, move to battle
      const otherCommitted = playerNum === "1" ? session.player2_committed : session.player1_committed;
      if (otherCommitted) {
        updateData.status = "battle";
      }

      gameStore.sessions.update(session.id, updateData);
    }

    setProofModal({ open: true, status: "verified", type: "board validity", txLink });
  };

  const handleProofModalClose = () => {
    setProofModal({ open: false, status: "generating" });
    // Navigate to battle or wait
    window.location.href = createPageUrl(`Battle?session=${sessionId}&player=${playerNum}`);
  };

  // Build preview board with hover
  const displayBoard = board.map(row => [...row]);
  if (hoverCell && selectedShip) {
    const size = getSelectedShipSize();
    const positions = getShipPositions(hoverCell.x, hoverCell.y, size, orientation);
    positions.forEach(({ x, y }) => {
      if (y < 8 && x < 8 && displayBoard[y][x] === "water") {
        displayBoard[y][x] = "hover";
      }
    });
  }

  return (
    <div className="min-h-screen p-4 md:p-8">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6"
        >
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-cyan-500/50 font-medium mb-1">
            <Shield className="w-3 h-3" />
            Session {sessionId} · Player {playerNum}
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-white">
            Deploy Your Fleet
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Position your ships on the grid. Drag or click to place, then commit with a ZK proof.
          </p>
        </motion.div>

        {/* Tooltip */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3 }}
          className="bg-cyan-500/5 border border-cyan-500/15 rounded-xl p-3 mb-6 flex items-start gap-2.5"
        >
          <Info className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
          <p className="text-xs text-slate-400 leading-relaxed">
            <strong className="text-cyan-300">How it works:</strong> Your board layout is hashed with Poseidon2 
            and a ZK proof of validity is generated locally. Only the hash goes on-chain — your fleet positions 
            remain private until the game ends.
          </p>
        </motion.div>

        {/* Error */}
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -5 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 mb-4 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-red-400" />
            <span className="text-xs text-red-300">{error}</span>
          </motion.div>
        )}

        {/* Main layout */}
        <div className="grid lg:grid-cols-[1fr_280px] gap-6">
          {/* Grid */}
          <div>
            <BattleGrid
              title="Your Board"
              subtitle="Click cells to place ships"
              board={displayBoard}
              isOwnBoard
              isSelectable={!!selectedShip}
              onCellClick={handleCellClick}
              onCellHover={handleCellHover}
              onCellLeave={handleCellLeave}
              onDragOver={handleCellHover}
              onDrop={handleDrop}
            />

            {/* Action buttons */}
            <div className="flex gap-3 mt-4">
              <Button
                onClick={handleCommitBoard}
                disabled={placedShips.length < 5}
                className="flex-1 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-semibold h-12 shadow-lg shadow-cyan-500/20 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <Shield className="w-4 h-4 mr-2" />
                Commit Board (ZK Proof)
              </Button>
              <Button
                onClick={handleReset}
                variant="outline"
                className="border-slate-600 text-slate-400 hover:text-white h-12"
              >
                Reset
              </Button>
            </div>
          </div>

          {/* Ship palette */}
          <div>
            <ShipPalette
              placedShips={placedShips}
              selectedShip={selectedShip}
              onSelectShip={setSelectedShip}
              onRotate={() => setOrientation(o => o === "horizontal" ? "vertical" : "horizontal")}
              orientation={orientation}
            />
          </div>
        </div>
      </div>

      <ProofStatusModal
        isOpen={proofModal.open}
        status={proofModal.status}
        proofType={proofModal.type}
        txLink={proofModal.txLink}
        onClose={handleProofModalClose}
      />
    </div>
  );
}