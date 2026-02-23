import React, { useState, useCallback, useEffect } from "react";
import { useWallet } from "@/hooks/useWallet";
import { useGame } from "@/hooks/useGame";
import { createPageUrl } from "@/utils";
import { motion } from "framer-motion";
import { Shield, RotateCw, Anchor, AlertCircle, Info, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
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
} from "@/components/game/GameEngine";

/**
 * ShipPlacement — Place ships on the grid and commit with a ZK proof.
 *
 * Uses useGame().commitBoard() which:
 *  1. Generates a random salt
 *  2. Computes Poseidon2(board || salt) via the hash_helper circuit
 *  3. Generates a board_validity proof via UltraHonk
 *  4. Saves board + salt + hash to IndexedDB (never leaves browser)
 *  5. Submits the hash + proof to the Soroban contract
 */

export default function ShipPlacement() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get("session");
  const opponentFromUrl = params.get("opponent");

  const { connected, publicKey } = useWallet();

  const [opponentAddress, setOpponentAddress] = useState(opponentFromUrl || "");
  const {
    commitBoard: commitBoardAction,
    proofStatus,
    clearProofStatus,
    gameState,
    myBoardCommitted,
    opponentBoardCommitted,
    isOnChain,
  } = useGame(sessionId, { opponentAddress: opponentAddress || undefined });

  const [board, setBoard] = useState(createEmptyBoard());
  const [placedShips, setPlacedShips] = useState([]);
  const [shipPositions, setShipPositions] = useState({});
  const [selectedShip, setSelectedShip] = useState(null);
  const [orientation, setOrientation] = useState("horizontal");
  const [hoverCell, setHoverCell] = useState(null);
  const [hoverValid, setHoverValid] = useState(false);
  const [error, setError] = useState(null);
  const [committed, setCommitted] = useState(false);

  // If board already committed, show waiting state
  useEffect(() => {
    if (myBoardCommitted) setCommitted(true);
  }, [myBoardCommitted]);

  // If both committed, navigate to battle
  useEffect(() => {
    if (myBoardCommitted && opponentBoardCommitted) {
      toast.success("Both boards committed! Starting battle...");
      setTimeout(() => {
        window.location.href = createPageUrl(`Battle?session=${sessionId}`);
      }, 1500);
    }
  }, [myBoardCommitted, opponentBoardCommitted, sessionId]);

  const getSelectedShipSize = useCallback(() => {
    const ship = SHIPS.find((s) => s.id === selectedShip);
    return ship?.size || 0;
  }, [selectedShip]);

  const handleCellClick = (x, y) => {
    if (!selectedShip || committed) return;
    const size = getSelectedShipSize();
    if (!canPlaceShip(board, x, y, size, orientation)) {
      setError("Invalid placement — ships cannot overlap or go out of bounds.");
      setTimeout(() => setError(null), 2000);
      return;
    }
    const newBoard = placeShip(board, x, y, size, orientation);
    const positions = getShipPositions(x, y, size, orientation);
    setBoard(newBoard);
    setPlacedShips((prev) => [...prev, selectedShip]);
    setShipPositions((prev) => ({ ...prev, [selectedShip]: positions }));
    setSelectedShip(null);
    setError(null);
  };

  const handleDrop = (x, y, e) => {
    if (committed) return;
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
    setPlacedShips((prev) => [...prev, shipId]);
    setShipPositions((prev) => ({ ...prev, [shipId]: positions }));
    setSelectedShip(null);
    setError(null);
  };

  const handleCellHover = (x, y) => {
    if (!selectedShip || committed) return;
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
    if (committed) return;
    setBoard(createEmptyBoard());
    setPlacedShips([]);
    setShipPositions({});
    setSelectedShip(null);
    setError(null);
  };

  /**
   * Convert placed ships to the [row, col, isHorizontal, length] format
   * expected by the ZK circuit.
   */
  const buildShipTuples = () => {
    const shipOrder = ["carrier", "battleship", "cruiser", "submarine", "destroyer"];
    return shipOrder.map((shipId) => {
      const positions = shipPositions[shipId];
      if (!positions || positions.length === 0) return [0, 0, 1, 0];
      const ship = SHIPS.find((s) => s.id === shipId);
      const firstPos = positions[0];
      const isHorizontal =
        positions.length > 1 && positions[1].x !== positions[0].x ? 1 : 0;
      return [firstPos.y, firstPos.x, isHorizontal, ship.size];
    });
  };

  const handleCommitBoard = async () => {
    if (!isBoardComplete(board)) {
      setError("Place all 5 ships before committing.");
      return;
    }
    if (!connected || !publicKey) {
      setError("Connect your wallet first.");
      return;
    }

    setError(null);

    try {
      const flatBoard = encodeBoardFlat(board);
      const ships = buildShipTuples();

      await commitBoardAction(flatBoard, ships, board, shipPositions);

      setCommitted(true);
      toast.success("Board committed! Waiting for opponent...");
    } catch (err) {
      console.error("Commit board error:", err);
      setError(err.message || "Failed to commit board. Try again.");
    }
  };

  // Map proofStatus to ProofStatusModal props
  const getModalState = () => {
    if (!proofStatus) return { open: false, status: "generating" };

    const statusMap = {
      generating: "generating",
      hashing: "generating",
      proving: "generating",
      submitting: "submitting",
      verified: "verified",
      error: "error",
    };

    return {
      open: true,
      status: statusMap[proofStatus.status] || "generating",
      type: "board validity",
      txLink: proofStatus.explorerUrl || null,
    };
  };

  const modalState = getModalState();

  // Build preview board with hover
  const displayBoard = board.map((row) => [...row]);
  if (hoverCell && selectedShip && !committed) {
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
            Session #{sessionId}
            {publicKey && (
              <span className="text-slate-600 ml-2">
                · {publicKey.slice(0, 6)}...{publicKey.slice(-4)}
              </span>
            )}
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-white">
            {committed ? "Fleet Deployed ✓" : "Deploy Your Fleet"}
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {committed
              ? "Your board has been committed on-chain. Waiting for your opponent..."
              : "Position your ships on the grid. Drag or click to place, then commit with a ZK proof."}
          </p>
        </motion.div>

        {/* Committed / Waiting banner */}
        {committed && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="bg-green-500/5 border border-green-500/15 rounded-xl p-4 mb-6 flex items-center gap-3"
          >
            <div className="w-8 h-8 rounded-full bg-green-500/10 flex items-center justify-center">
              <Shield className="w-4 h-4 text-green-400" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-green-300">Board Committed</p>
              <p className="text-xs text-slate-500">
                {opponentBoardCommitted
                  ? "Both boards committed — starting battle!"
                  : "Waiting for opponent to commit their board..."}
              </p>
            </div>
            {!opponentBoardCommitted && (
              <Loader2 className="w-5 h-5 text-cyan-400 animate-spin" />
            )}
          </motion.div>
        )}

        {/* Tooltip */}
        {!committed && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3 }}
            className="bg-cyan-500/5 border border-cyan-500/15 rounded-xl p-3 mb-6 flex items-start gap-2.5"
          >
            <Info className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
            <p className="text-xs text-slate-400 leading-relaxed">
              <strong className="text-cyan-300">How it works:</strong> Your board
              layout is hashed with Poseidon2 and a ZK proof of validity is
              generated locally. Only the hash goes on-chain — your fleet positions
              remain private until the game ends.
            </p>
          </motion.div>
        )}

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
              subtitle={committed ? "Board locked" : "Click cells to place ships"}
              board={displayBoard}
              isOwnBoard
              isSelectable={!!selectedShip && !committed}
              onCellClick={handleCellClick}
              onCellHover={handleCellHover}
              onCellLeave={handleCellLeave}
              onDragOver={handleCellHover}
              onDrop={handleDrop}
            />

            {/* Action buttons */}
            {!committed && (
              <div className="space-y-3 mt-4">
                {/* Opponent address — needed to create the on-chain game */}
                {isOnChain && !gameState && !opponentFromUrl && (
                  <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-3">
                    <label className="text-[10px] uppercase tracking-wider text-amber-400 font-medium mb-1.5 block">
                      ⚠ Opponent Stellar Address (Required)
                    </label>
                    <Input
                      value={opponentAddress}
                      onChange={(e) => setOpponentAddress(e.target.value.trim())}
                      placeholder="G... (your opponent's Stellar address)"
                      className="bg-[#0a0e1a] border-amber-500/20 text-white placeholder:text-slate-600 font-mono text-xs h-10"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Paste your opponent's Stellar address before committing. This creates the game on-chain for both of you.
                    </p>
                  </div>
                )}
                <div className="flex gap-3">
                  <Button
                    onClick={handleCommitBoard}
                    disabled={
                      placedShips.length < 5 ||
                      !connected ||
                      (isOnChain && !gameState && !opponentFromUrl && !opponentAddress)
                    }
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
            )}

            {committed && !opponentBoardCommitted && (
              <div className="mt-4 text-center">
                <p className="text-xs text-slate-500">
                  Share this link with your opponent:
                </p>
                <p className="text-xs text-cyan-400 font-mono mt-1 break-all select-all cursor-pointer"
                   onClick={() => {
                     const link = `${window.location.origin}${window.location.pathname}?session=${sessionId}&opponent=${publicKey}`;
                     navigator.clipboard.writeText(link);
                     toast.success("Link copied!");
                   }}
                >
                  {`${window.location.origin}${window.location.pathname}?session=${sessionId}&opponent=${publicKey}`}
                </p>
                <p className="text-[10px] text-slate-600 mt-1">Click to copy</p>
              </div>
            )}
          </div>

          {/* Ship palette */}
          <div>
            <ShipPalette
              placedShips={placedShips}
              selectedShip={committed ? null : selectedShip}
              onSelectShip={committed ? () => {} : setSelectedShip}
              onRotate={() =>
                setOrientation((o) =>
                  o === "horizontal" ? "vertical" : "horizontal"
                )
              }
              orientation={orientation}
            />

            {/* Proof progress */}
            {proofStatus && proofStatus.status !== "verified" && proofStatus.status !== "error" && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="mt-4 bg-[#0f1629]/80 rounded-xl border border-cyan-500/10 p-4"
              >
                <div className="flex items-center gap-2 mb-2">
                  <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />
                  <span className="text-xs text-cyan-300 font-medium">
                    {proofStatus.status === "hashing" && "Computing board hash..."}
                    {proofStatus.status === "proving" && "Generating ZK proof..."}
                    {proofStatus.status === "submitting" && "Submitting to Stellar..."}
                    {proofStatus.status === "generating" && "Preparing..."}
                  </span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-1.5">
                  <div
                    className="bg-gradient-to-r from-cyan-500 to-blue-500 h-1.5 rounded-full transition-all duration-500"
                    style={{ width: `${proofStatus.progress || 0}%` }}
                  />
                </div>
              </motion.div>
            )}
          </div>
        </div>
      </div>

      <ProofStatusModal
        isOpen={modalState.open && (modalState.status === "verified" || modalState.status === "error")}
        status={modalState.status}
        proofType={modalState.type}
        txLink={modalState.txLink}
        onClose={() => {
          clearProofStatus();
          if (committed && opponentBoardCommitted) {
            window.location.href = createPageUrl(`Battle?session=${sessionId}`);
          }
        }}
      />
    </div>
  );
}