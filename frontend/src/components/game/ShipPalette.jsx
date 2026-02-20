import React from "react";
import { motion } from "framer-motion";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SHIPS = [
  { id: "carrier", name: "Carrier", size: 5, color: "from-cyan-600 to-cyan-800" },
  { id: "battleship", name: "Battleship", size: 4, color: "from-blue-600 to-blue-800" },
  { id: "cruiser", name: "Cruiser", size: 3, color: "from-indigo-600 to-indigo-800" },
  { id: "submarine", name: "Submarine", size: 3, color: "from-violet-600 to-violet-800" },
  { id: "destroyer", name: "Destroyer", size: 2, color: "from-purple-600 to-purple-800" },
];

export default function ShipPalette({ placedShips, selectedShip, onSelectShip, onRotate, orientation }) {
  const isPlaced = (shipId) => placedShips?.includes(shipId);

  const handleDragStart = (e, ship) => {
    e.dataTransfer.setData("shipId", ship.id);
    e.dataTransfer.setData("shipSize", ship.size.toString());
    onSelectShip(ship.id);
  };

  return (
    <div className="bg-[#0f1629]/80 rounded-xl border border-cyan-500/10 p-4">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-semibold text-white">Fleet</h3>
          <p className="text-[10px] text-slate-500 mt-0.5">
            {placedShips?.length || 0}/5 deployed
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onRotate}
          className="h-8 w-8 p-0 border-cyan-500/20 bg-cyan-500/5 hover:bg-cyan-500/15 text-cyan-400"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      <div className="text-[9px] text-slate-500 mb-3 uppercase tracking-wider font-medium">
        {orientation === "horizontal" ? "→ Horizontal" : "↓ Vertical"}
      </div>

      <div className="space-y-2">
        {SHIPS.map((ship) => {
          const placed = isPlaced(ship.id);
          const selected = selectedShip === ship.id;

          return (
            <motion.div
              key={ship.id}
              draggable={!placed}
              onDragStart={(e) => handleDragStart(e, ship)}
              onClick={() => !placed && onSelectShip(ship.id)}
              className={cn(
                "group relative flex items-center gap-3 p-2.5 rounded-lg cursor-pointer transition-all duration-200",
                placed
                  ? "bg-green-500/5 border border-green-500/15 opacity-50 cursor-not-allowed"
                  : selected
                  ? "bg-cyan-500/10 border border-cyan-400/30 shadow-lg shadow-cyan-500/5"
                  : "bg-white/[0.02] border border-transparent hover:bg-white/[0.04] hover:border-cyan-500/15"
              )}
              whileHover={!placed ? { x: 4 } : {}}
            >
              {/* Ship visual */}
              <div className="flex gap-[2px]">
                {Array.from({ length: ship.size }).map((_, i) => (
                  <div
                    key={i}
                    className={cn(
                      "w-5 h-5 rounded-[3px] bg-gradient-to-br shadow-sm",
                      placed ? "from-green-600/40 to-green-700/40" : ship.color,
                      i === 0 && "rounded-l-md",
                      i === ship.size - 1 && "rounded-r-md"
                    )}
                  />
                ))}
              </div>

              {/* Ship info */}
              <div className="flex-1 min-w-0">
                <p className={cn(
                  "text-xs font-medium",
                  placed ? "text-green-400/60" : "text-white"
                )}>
                  {ship.name}
                </p>
                <p className="text-[9px] text-slate-500">
                  {ship.size} cells
                </p>
              </div>

              {placed && (
                <div className="text-[9px] text-green-400/60 font-medium">✓</div>
              )}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

export { SHIPS };