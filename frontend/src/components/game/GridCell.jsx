import React from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { Flame, Droplets, Circle } from "lucide-react";

export default function GridCell({
  x,
  y,
  state = "water", // water, ship, hit, miss, sonar, hover
  isOwnBoard = false,
  isSelectable = false,
  isSonarRegion = false,
  onClick,
  onMouseEnter,
  onMouseLeave,
  onDragOver,
  onDrop,
  shipId,
}) {
  const getStyles = () => {
    switch (state) {
      case "ship":
        return "bg-slate-600/80 border-slate-500/50 shadow-inner";
      case "hit":
        return "bg-red-500/30 border-red-500/50";
      case "miss":
        return "bg-slate-700/50 border-slate-600/30";
      case "sonar":
        return "bg-yellow-400/20 border-yellow-400/40 sonar-pulse";
      case "hover":
        return "bg-cyan-400/20 border-cyan-400/40";
      default:
        return "bg-[#0f1629]/60 border-cyan-500/8 hover:border-cyan-400/30";
    }
  };

  return (
    <motion.div
      className={cn(
        "relative w-full aspect-square border rounded-sm cursor-pointer transition-all duration-150",
        getStyles(),
        isSelectable && state === "water" && "hover:bg-cyan-400/15 hover:border-cyan-400/40",
        isSonarRegion && "ring-1 ring-yellow-400/50 sonar-pulse"
      )}
      onClick={() => onClick?.(x, y)}
      onMouseEnter={() => onMouseEnter?.(x, y)}
      onMouseLeave={() => onMouseLeave?.(x, y)}
      onDragOver={(e) => { e.preventDefault(); onDragOver?.(x, y); }}
      onDrop={(e) => { e.preventDefault(); onDrop?.(x, y, e); }}
      whileHover={isSelectable ? { scale: 1.08 } : {}}
      whileTap={isSelectable ? { scale: 0.92 } : {}}
    >
      {state === "hit" && (
        <motion.div
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="absolute inset-0 flex items-center justify-center"
        >
          <Flame className="w-3/5 h-3/5 text-red-400 drop-shadow-lg" />
        </motion.div>
      )}

      {state === "miss" && (
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          className="absolute inset-0 flex items-center justify-center"
        >
          <Droplets className="w-2/5 h-2/5 text-slate-500" />
        </motion.div>
      )}

      {state === "ship" && isOwnBoard && (
        <div className="absolute inset-1 rounded-sm bg-gradient-to-br from-slate-500/40 to-slate-600/40" />
      )}

      {isSonarRegion && state !== "hit" && state !== "miss" && (
        <div className="absolute inset-0 bg-yellow-400/10 rounded-sm" />
      )}
    </motion.div>
  );
}