import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Shield, CheckCircle2, Clock, AlertCircle, ExternalLink, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

export default function ProofLogPanel({ proofs }) {
  const getStatusIcon = (status) => {
    switch (status) {
      case "verified": return <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />;
      case "generated": return <Shield className="w-3.5 h-3.5 text-cyan-400" />;
      case "pending": return <Clock className="w-3.5 h-3.5 text-slate-500" />;
      case "generating": return <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />;
      case "failed": return <AlertCircle className="w-3.5 h-3.5 text-red-400" />;
      default: return <Clock className="w-3.5 h-3.5 text-slate-500" />;
    }
  };

  const getTypeBadge = (type) => {
    const colors = {
      board_validity: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
      hit_miss: "bg-red-500/10 text-red-400 border-red-500/20",
      sonar: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
    };
    return colors[type] || "bg-slate-500/10 text-slate-400 border-slate-500/20";
  };

  return (
    <div className="space-y-2">
      <AnimatePresence initial={false}>
        {(!proofs || proofs.length === 0) ? (
          <div className="text-center py-12">
            <Shield className="w-8 h-8 text-slate-600 mx-auto mb-3" />
            <p className="text-sm text-slate-500">No proofs generated yet</p>
            <p className="text-xs text-slate-600 mt-1">Start a game to see ZK proofs</p>
          </div>
        ) : (
          [...proofs].reverse().map((proof, i) => (
            <motion.div
              key={proof.id || i}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-[#0f1629]/80 border border-cyan-500/10 rounded-xl p-4"
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5">{getStatusIcon(proof.status)}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <Badge
                      variant="outline"
                      className={cn("text-[9px] px-1.5 py-0", getTypeBadge(proof.type))}
                    >
                      {proof.type?.replace(/_/g, " ")}
                    </Badge>
                    <span className="text-[9px] text-slate-500 font-mono">
                      {proof.timestamp ? new Date(proof.timestamp).toLocaleTimeString() : ""}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{proof.description}</p>
                  {proof.tx_link && (
                    <a
                      href={proof.tx_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 text-[10px] text-cyan-500/60 hover:text-cyan-400 mt-1.5 transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      View on Stellar Explorer
                    </a>
                  )}
                </div>
              </div>
            </motion.div>
          ))
        )}
      </AnimatePresence>
    </div>
  );
}