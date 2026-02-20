import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Crosshair, Clock, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

export default function TurnIndicator({ isYourTurn, player1, player2, currentPlayer, turnNumber }) {
  const shortenAddr = (addr) => {
    if (!addr) return "???";
    if (addr.length <= 12) return addr;
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  };

  return (
    <motion.div
      layout
      className={cn(
        "relative overflow-hidden rounded-xl border p-4 transition-all duration-500",
        isYourTurn
          ? "bg-gradient-to-r from-cyan-500/10 to-blue-500/10 border-cyan-500/30 shadow-lg shadow-cyan-500/10"
          : "bg-[#0f1629]/60 border-slate-700/30"
      )}
    >
      {/* Animated background pulse */}
      {isYourTurn && (
        <motion.div
          className="absolute inset-0 bg-gradient-to-r from-cyan-500/5 to-transparent"
          animate={{ opacity: [0.3, 0.6, 0.3] }}
          transition={{ duration: 2, repeat: Infinity }}
        />
      )}

      <div className="relative flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className={cn(
            "w-10 h-10 rounded-xl flex items-center justify-center",
            isYourTurn
              ? "bg-cyan-500/20 text-cyan-400"
              : "bg-slate-700/50 text-slate-500"
          )}>
            {isYourTurn ? <Crosshair className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
          </div>
          <div>
            <AnimatePresence mode="wait">
              <motion.p
                key={isYourTurn ? "your" : "waiting"}
                initial={{ y: 10, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -10, opacity: 0 }}
                className={cn(
                  "text-sm font-bold",
                  isYourTurn ? "text-cyan-300" : "text-slate-400"
                )}
              >
                {isYourTurn ? "Your Turn – Fire!" : "Opponent's Turn"}
              </motion.p>
            </AnimatePresence>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {shortenAddr(player1)} vs {shortenAddr(player2)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Zap className="w-3.5 h-3.5 text-yellow-400/60" />
          <span className="text-xs font-mono text-slate-400">Turn {turnNumber || 1}</span>
        </div>
      </div>
    </motion.div>
  );
}