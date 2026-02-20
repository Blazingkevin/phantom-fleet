import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Shield, CheckCircle2, Loader2, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ProofStatusModal({ isOpen, status, proofType, txLink, onClose }) {
  // status: "generating" | "submitting" | "verified" | "error"

  const content = {
    generating: {
      icon: <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />,
      title: "Generating ZK Proof",
      subtitle: `Creating ${proofType || "validity"} proof...`,
      description: "Your move is being cryptographically proven without revealing your board.",
    },
    submitting: {
      icon: <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />,
      title: "Submitting to Chain",
      subtitle: "Broadcasting transaction to Stellar Testnet...",
      description: "The proof is being verified on-chain.",
    },
    verified: {
      icon: <CheckCircle2 className="w-8 h-8 text-green-400" />,
      title: "Proof Verified ✓",
      subtitle: "Zero-knowledge proof accepted on-chain.",
      description: "Your move has been cryptographically verified without exposing your strategy.",
    },
    error: {
      icon: <Shield className="w-8 h-8 text-red-400" />,
      title: "Proof Failed",
      subtitle: "There was an issue generating or verifying the proof.",
      description: "Please try your move again.",
    },
  };

  const c = content[status] || content.generating;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            className="bg-[#0f1629] border border-cyan-500/20 rounded-2xl p-8 max-w-sm w-full mx-4 shadow-2xl shadow-cyan-500/10"
          >
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-2xl bg-[#0a0e1a] border border-cyan-500/10 flex items-center justify-center mb-5">
                {c.icon}
              </div>
              <h3 className="text-lg font-bold text-white mb-1">{c.title}</h3>
              <p className="text-sm text-cyan-400/70 mb-2">{c.subtitle}</p>
              <p className="text-xs text-slate-500 leading-relaxed mb-6">{c.description}</p>

              {status === "verified" && txLink && (
                <a
                  href={txLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-xs text-cyan-400 hover:text-cyan-300 mb-4 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  View on Stellar Explorer
                </a>
              )}

              {(status === "verified" || status === "error") && (
                <Button
                  onClick={onClose}
                  className="w-full bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/20"
                  variant="outline"
                >
                  Continue
                </Button>
              )}

              {(status === "generating" || status === "submitting") && (
                <div className="flex items-center gap-2 text-[10px] text-slate-500">
                  <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                  Please wait...
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}