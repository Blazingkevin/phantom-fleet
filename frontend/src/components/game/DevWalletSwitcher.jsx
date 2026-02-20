import React from "react";
import { motion } from "framer-motion";
import { User, ArrowLeftRight } from "lucide-react";
import { cn } from "@/lib/utils";

export default function DevWalletSwitcher({ currentPlayer, onSwitch }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-orange-500/10 border border-orange-500/20 rounded-xl p-3 flex items-center justify-between"
    >
      <div className="flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-orange-400 animate-pulse" />
        <span className="text-[10px] uppercase tracking-wider text-orange-400/70 font-semibold">Dev Mode</span>
      </div>
      
      <div className="flex items-center gap-2">
        <div
          className={cn(
            "px-3 py-1.5 rounded-lg text-xs font-medium transition-all",
            currentPlayer === 1
              ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30"
              : "bg-white/5 text-slate-500 border border-transparent"
          )}
        >
          <User className="w-3 h-3 inline mr-1" />
          Player 1
        </div>

        <button
          onClick={onSwitch}
          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-all"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>

        <div
          className={cn(
            "px-3 py-1.5 rounded-lg text-xs font-medium transition-all",
            currentPlayer === 2
              ? "bg-orange-500/20 text-orange-300 border border-orange-500/30"
              : "bg-white/5 text-slate-500 border border-transparent"
          )}
        >
          <User className="w-3 h-3 inline mr-1" />
          Player 2
        </div>
      </div>
    </motion.div>
  );
}