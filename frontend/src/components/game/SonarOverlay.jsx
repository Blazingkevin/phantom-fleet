import React, { useState } from "react";
import { motion } from "framer-motion";
import { Radar, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function SonarOverlay({ isActive, onScan, onCancel, sonarResult, startCell, endCell, onClearSelection }) {

  const getRegion = () => {
    if (!startCell || !endCell) return null;
    return {
      x1: Math.min(startCell.x, endCell.x),
      y1: Math.min(startCell.y, endCell.y),
      x2: Math.max(startCell.x, endCell.x),
      y2: Math.max(startCell.y, endCell.y),
    };
  };

  const handleScan = () => {
    const region = getRegion();
    if (region) {
      onScan(region);
      onClearSelection?.();
    }
  };

  const handleCancel = () => {
    onClearSelection?.();
    onCancel();
  };

  if (!isActive) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      className="bg-yellow-400/5 border border-yellow-400/20 rounded-xl p-4 mt-3"
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Radar className="w-4 h-4 text-yellow-400 animate-pulse" />
          <span className="text-sm font-medium text-yellow-300">Sonar Scan Mode</span>
        </div>
        <button onClick={handleCancel} className="text-slate-500 hover:text-white transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>
      
      <p className="text-xs text-slate-400 mb-3">
        Click two cells on opponent's grid to select a scan region (max 3×3).
      </p>

      {sonarResult !== null && sonarResult !== undefined && (
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="bg-yellow-400/10 border border-yellow-400/30 rounded-lg p-3 mb-3 text-center"
        >
          <p className="text-lg font-bold text-yellow-300">{sonarResult}</p>
          <p className="text-[10px] text-yellow-400/60 mt-0.5">ship cells detected</p>
        </motion.div>
      )}

      <div className="flex gap-2">
        <Button
          onClick={handleScan}
          disabled={!startCell || !endCell}
          className="flex-1 bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-300 border border-yellow-500/30"
          variant="outline"
          size="sm"
        >
          <Radar className="w-3.5 h-3.5 mr-1.5" />
          Scan Region
        </Button>
        <Button
          onClick={handleCancel}
          variant="outline"
          size="sm"
          className="border-slate-600 text-slate-400"
        >
          Cancel
        </Button>
      </div>
    </motion.div>
  );
}

export function useSonar() {
  const [sonarActive, setSonarActive] = useState(false);
  const [sonarResult, setSonarResult] = useState(null);
  const [sonarRegions, setSonarRegions] = useState([]);

  const activateSonar = () => {
    setSonarActive(true);
    setSonarResult(null);
  };

  const deactivateSonar = () => {
    setSonarActive(false);
    setSonarResult(null);
  };

  const completeSonar = (region, count) => {
    setSonarResult(count);
    setSonarRegions(prev => [...prev, { ...region, count }]);
  };

  return { sonarActive, sonarResult, sonarRegions, activateSonar, deactivateSonar, completeSonar };
}