import React from "react";
import GridCell from "./GridCell";
import { cn } from "@/lib/utils";

const COL_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const ROW_LABELS = ["1", "2", "3", "4", "5", "6", "7", "8"];

export default function BattleGrid({
  title,
  subtitle,
  board, // 8x8 2D array of states
  isOwnBoard = false,
  isSelectable = false,
  sonarRegion = null, // {x1,y1,x2,y2}
  onCellClick,
  onCellHover,
  onCellLeave,
  onDragOver,
  onDrop,
  hoverCell = null,
  className,
}) {
  const isSonarCell = (x, y) => {
    if (!sonarRegion) return false;
    return x >= sonarRegion.x1 && x <= sonarRegion.x2 && y >= sonarRegion.y1 && y <= sonarRegion.y2;
  };

  return (
    <div className={cn("flex flex-col", className)}>
      {/* Title */}
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-white tracking-wide">{title}</h3>
        {subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>}
      </div>

      {/* Grid container */}
      <div className="bg-[#0a0e1a]/80 rounded-xl border border-cyan-500/10 p-3 shadow-xl shadow-black/20">
        {/* Column labels */}
        <div className="grid grid-cols-[24px_repeat(8,1fr)] gap-[2px] mb-[2px]">
          <div />
          {COL_LABELS.map((label) => (
            <div key={label} className="text-center text-[9px] font-mono text-cyan-500/40 font-medium py-1">
              {label}
            </div>
          ))}
        </div>

        {/* Rows */}
        {ROW_LABELS.map((rowLabel, y) => (
          <div key={y} className="grid grid-cols-[24px_repeat(8,1fr)] gap-[2px] mb-[2px]">
            <div className="flex items-center justify-center text-[9px] font-mono text-cyan-500/40 font-medium">
              {rowLabel}
            </div>
            {COL_LABELS.map((_, x) => (
              <GridCell
                key={`${x}-${y}`}
                x={x}
                y={y}
                state={
                  hoverCell && hoverCell.x === x && hoverCell.y === y
                    ? "hover"
                    : board[y]?.[x] || "water"
                }
                isOwnBoard={isOwnBoard}
                isSelectable={isSelectable}
                isSonarRegion={isSonarCell(x, y)}
                onClick={onCellClick}
                onMouseEnter={onCellHover}
                onMouseLeave={onCellLeave}
                onDragOver={onDragOver}
                onDrop={onDrop}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}