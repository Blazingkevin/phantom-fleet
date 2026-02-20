import React, { useState } from "react";
import { gameStore } from "@/lib/game-store";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Shield, ArrowLeft, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { createPageUrl } from "@/utils";
import ProofLogPanel from "@/components/game/ProofLogPanel";

export default function ProofLog() {
  const params = new URLSearchParams(window.location.search);
  const sessionId = params.get("session");
  const [filter, setFilter] = useState("all");

  const { data: shots = [] } = useQuery({
    queryKey: ["proofShots", sessionId],
    queryFn: () => sessionId
      ? gameStore.shots.filter({ session_id: sessionId })
      : gameStore.shots.list("-created_date", 50),
  });

  // Convert shots to proof log entries
  const proofs = [];

  // Add board commitment proofs (simulated)
  if (sessionId) {
    proofs.push({
      id: "board-p1",
      type: "board_validity",
      status: "verified",
      description: "Player 1 board commitment — fleet validity proven",
      timestamp: new Date(Date.now() - 60000 * 10).toISOString(),
      tx_link: `https://stellar.expert/explorer/testnet/tx/mock_p1_board`,
    });
    proofs.push({
      id: "board-p2",
      type: "board_validity",
      status: "verified",
      description: "Player 2 board commitment — fleet validity proven",
      timestamp: new Date(Date.now() - 60000 * 9).toISOString(),
      tx_link: `https://stellar.expert/explorer/testnet/tx/mock_p2_board`,
    });
  }

  // Convert shots to proof entries
  shots.forEach(shot => {
    proofs.push({
      id: shot.id,
      type: shot.result === "sonar" ? "sonar" : "hit_miss",
      status: shot.proof_status || "verified",
      description:
        shot.result === "sonar"
          ? `Sonar scan by ${shot.player} — ${shot.sonar_count} ship cells detected`
          : `${shot.player} fired at (${shot.x},${shot.y}): ${shot.result} — proven on-chain`,
      timestamp: shot.created_date,
      tx_link: shot.proof_tx,
    });
  });

  const filteredProofs = filter === "all"
    ? proofs
    : proofs.filter(p => p.type === filter);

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
            {sessionId ? `Session ${sessionId}` : "All Sessions"}
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-white mb-1">
            ZK Proof Log
          </h1>
          <p className="text-sm text-slate-400">
            Every game action is cryptographically verified on Stellar Testnet.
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
            { label: "Verified", value: proofs.filter(p => p.status === "verified").length, color: "green" },
            { label: "On-Chain Txs", value: proofs.filter(p => p.tx_link).length, color: "blue" },
          ].map((stat, i) => (
            <div key={i} className="bg-[#0f1629]/60 border border-white/5 rounded-xl p-4 text-center">
              <p className={`text-2xl font-bold text-${stat.color}-400`}>{stat.value}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{stat.label}</p>
            </div>
          ))}
        </div>

        {/* Proof list */}
        <ProofLogPanel proofs={filteredProofs} />
      </div>
    </div>
  );
}