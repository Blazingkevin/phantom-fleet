import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Flame, Droplets, Radar, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";

const COL_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H"];

export default function ShotHistory({ shots, currentPlayer }) {
  const formatCoord = (x, y) => `${COL_LABELS[x]}${y + 1}`;

  const getIcon = (result) => {
    switch (result) {
      case "hit": return <Flame className="w-3.5 h-3.5 text-red-400" />;
      case "miss": return <Droplets className="w-3.5 h-3.5 text-slate-500" />;
      case "sonar": return <Radar className="w-3.5 h-3.5 text-yellow-400" />;
      case "sonar-pending":
      case "pending": return <Droplets className="w-3.5 h-3.5 text-amber-400 animate-pulse" />;
      default: return null;
    }
  };

  return (
    <div className="bg-[#0f1629]/80 rounded-xl border border-cyan-500/10 p-4">
      <h3 className="text-sm font-semibold text-white mb-3">Shot History</h3>

      <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
        <AnimatePresence initial={false}>
          {(!shots || shots.length === 0) ? (
            <p className="text-xs text-slate-500 text-center py-6">No shots fired yet</p>
          ) : (
            [...shots].reverse().map((shot, i) => {
              const isYou = shot.player === currentPlayer;
              return (
                <motion.div
                  key={shot.id || i}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  className={cn(
                    "flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs",
                    "bg-white/[0.02] border border-transparent",
                    shot.result === "hit" && "border-red-500/10 bg-red-500/5",
                    shot.result === "pending" && "border-amber-500/10 bg-amber-500/5"
                  )}
                >
                  {getIcon(shot.result)}
                  <div className="flex-1 min-w-0">
                    <span className={cn("font-medium", isYou ? "text-cyan-300" : "text-orange-300")}>
                      {isYou ? "You" : "Opponent"}
                    </span>
                    {shot.result === "sonar" || shot.result === "sonar-pending" ? (
                      <span className="text-slate-400">
                        {shot.result === "sonar-pending"
                          ? " scanned region: waiting for response..."
                          : ` scanned region: ${shot.sonar_count || 0} ships detected`}
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        {" "}fired at {formatCoord(shot.x, shot.y)}:{" "}
                        <span className={cn(
                          "font-medium",
                          shot.result === "hit" ? "text-red-400" :
                          shot.result === "pending" ? "text-amber-400" : "text-slate-500"
                        )}>
                          {shot.result === "hit" ? "Hit!" : shot.result === "pending" ? "Waiting..." : "Miss"}
                        </span>
                      </span>
                    )}
                  </div>
                  {shot.proof_tx && (
                    <a
                      href={shot.proof_tx}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-500/40 hover:text-cyan-400 transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </motion.div>
              );
            })
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}