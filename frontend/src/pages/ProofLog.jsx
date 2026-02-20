import React, { useState } from "react";
import { useWallet } from "@/hooks/useWallet";
import { useGame } from "@/hooks/useGame";
import { motion } from "framer-motion";
import { Shield, ArrowLeft, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import ProofLogPanel from "@/components/game/ProofLogPanel";

/**
 * ProofLog — Display all ZK proofs generated during a game session.
 *
 * Reads game state from the contract (via useGame) and reconstructs
 * proof entries from the game data. In offline mode, shows local data.
 */

export default function ProofLog() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get("session");
  const [filter, setFilter] = useState("all");

  const { publicKey } = useWallet();
  const { gameState, isLoading } = useGame(sessionId);

  // Build proof entries from game state
  const proofs = [];

  if (gameState) {
    // Board commitment proofs
    if (gameState.player1_committed) {
      proofs.push({
        id: "board-p1",
        type: "board_validity",
        status: "verified",
        description: `Player 1 board commitment — fleet validity proven (hash: ${
          gameState.player1_board_hash
            ? typeof gameState.player1_board_hash === "string"
              ? gameState.player1_board_hash.slice(0, 12) + "..."
              : "on-chain"
            : "committed"
        })`,
        timestamp: new Date().toISOString(),
        tx_link: null,
      });
    }

    if (gameState.player2_committed) {
      proofs.push({
        id: "board-p2",
        type: "board_validity",
        status: "verified",
        description: `Player 2 board commitment — fleet validity proven (hash: ${
          gameState.player2_board_hash
            ? typeof gameState.player2_board_hash === "string"
              ? gameState.player2_board_hash.slice(0, 12) + "..."
              : "on-chain"
            : "committed"
        })`,
        timestamp: new Date().toISOString(),
        tx_link: null,
      });
    }

    // Shot proofs (we know how many shots were taken)
    const shotCount = gameState.shot_count || 0;
    for (let i = 0; i < shotCount; i++) {
      proofs.push({
        id: `shot-${i}`,
        type: "hit_miss",
        status: "verified",
        description: `Shot #${i + 1} — hit/miss verified with ZK proof`,
        timestamp: new Date().toISOString(),
        tx_link: null,
      });
    }

    // Sonar proofs
    const sonarCount = gameState.sonar_count || 0;
    for (let i = 0; i < sonarCount; i++) {
      proofs.push({
        id: `sonar-${i}`,
        type: "sonar",
        status: "verified",
        description: `Sonar scan #${i + 1} — ship count verified with ZK proof`,
        timestamp: new Date().toISOString(),
        tx_link: null,
      });
    }

    // If game has pending shot/sonar, show as "pending"
    if (gameState.has_pending_shot) {
      proofs.push({
        id: "pending-shot",
        type: "hit_miss",
        status: "pending",
        description: "Pending shot — awaiting ZK proof response",
        timestamp: new Date().toISOString(),
        tx_link: null,
      });
    }

    if (gameState.has_pending_sonar) {
      proofs.push({
        id: "pending-sonar",
        type: "sonar",
        status: "pending",
        description: "Pending sonar scan — awaiting ZK proof response",
        timestamp: new Date().toISOString(),
        tx_link: null,
      });
    }
  }

  const filteredProofs =
    filter === "all" ? proofs : proofs.filter((p) => p.type === filter);

  return (
    <div className="min-h-screen p-4 md:p-8">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6"
        >
          <Button
            variant="ghost"
            size="sm"
            className="text-slate-400 hover:text-white mb-3 -ml-2"
            onClick={() => history.back()}
          >
            <ArrowLeft className="w-4 h-4 mr-1" />
            Back
          </Button>
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-cyan-500/50 font-medium mb-1">
            <Shield className="w-3 h-3" />
            {sessionId ? `Session #${sessionId}` : "All Sessions"}
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-white mb-1">
            ZK Proof Log
          </h1>
          <p className="text-sm text-slate-400">
            Every game action is cryptographically verified on Stellar.
          </p>
        </motion.div>

        {/* Filters */}
        <div className="flex items-center gap-2 mb-6">
          <Filter className="w-4 h-4 text-slate-500" />
          {["all", "board_validity", "hit_miss", "sonar"].map((f) => (
            <Badge
              key={f}
              variant="outline"
              className={`cursor-pointer text-[10px] px-2.5 py-1 transition-all ${
                filter === f
                  ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/30"
                  : "bg-white/5 text-slate-500 border-slate-700/30 hover:text-white"
              }`}
              onClick={() => setFilter(f)}
            >
              {f === "all" ? "All" : f.replace(/_/g, " ")}
            </Badge>
          ))}
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3 mb-6">
          {[
            { label: "Total Proofs", value: proofs.length, color: "cyan" },
            {
              label: "Verified",
              value: proofs.filter((p) => p.status === "verified").length,
              color: "green",
            },
            {
              label: "Pending",
              value: proofs.filter((p) => p.status === "pending").length,
              color: "yellow",
            },
          ].map((stat, i) => (
            <div
              key={i}
              className="bg-[#0f1629]/60 border border-white/5 rounded-xl p-4 text-center"
            >
              <p className={`text-2xl font-bold text-${stat.color}-400`}>
                {stat.value}
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5">{stat.label}</p>
            </div>
          ))}
        </div>

        {/* Loading state */}
        {isLoading && (
          <div className="text-center py-12">
            <div className="w-6 h-6 border-2 border-cyan-500/30 border-t-cyan-400 rounded-full animate-spin mx-auto mb-3" />
            <p className="text-xs text-slate-500">Loading game data...</p>
          </div>
        )}

        {/* Proof list */}
        {!isLoading && <ProofLogPanel proofs={filteredProofs} />}

        {/* Game info */}
        {gameState && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="mt-8 bg-[#0f1629]/60 border border-white/5 rounded-xl p-6"
          >
            <h3 className="text-sm font-semibold text-white mb-4">Game State</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="text-slate-500">Status</div>
              <div className="text-white font-medium">{gameState.status}</div>
              <div className="text-slate-500">Player 1</div>
              <div className="text-white font-mono text-[10px]">
                {gameState.player1
                  ? `${gameState.player1.slice(0, 8)}...${gameState.player1.slice(-4)}`
                  : "—"}
              </div>
              <div className="text-slate-500">Player 2</div>
              <div className="text-white font-mono text-[10px]">
                {gameState.player2
                  ? `${gameState.player2.slice(0, 8)}...${gameState.player2.slice(-4)}`
                  : "—"}
              </div>
              <div className="text-slate-500">Shots Fired</div>
              <div className="text-white">{gameState.shot_count || 0}</div>
              <div className="text-slate-500">Sonar Scans</div>
              <div className="text-white">{gameState.sonar_count || 0}</div>
              <div className="text-slate-500">P1 Hits Taken</div>
              <div className="text-white">{gameState.player1_hits_taken || 0}</div>
              <div className="text-slate-500">P2 Hits Taken</div>
              <div className="text-white">{gameState.player2_hits_taken || 0}</div>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}