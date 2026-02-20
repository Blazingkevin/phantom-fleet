import React, { useState } from "react";
import { gameStore } from "@/lib/game-store";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { motion, AnimatePresence } from "framer-motion";
import {
  Anchor,
  Plus,
  LogIn,
  Users,
  Shield,
  Crosshair,
  Clock,
  Zap,
  Ship,
  ChevronRight,
  Sparkles
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export default function Lobby() {
  const [joinSessionId, setJoinSessionId] = useState("");
  const queryClient = useQueryClient();

  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ["gameSessions"],
    queryFn: () => gameStore.sessions.list("-created_date", 20),
  });

  const createGameMutation = useMutation({
    mutationFn: async () => {
      const sessionId = `PF-${Date.now().toString(36).toUpperCase()}`;
      const session = gameStore.sessions.create({
        session_id: sessionId,
        player1: "player1",
        status: "waiting",
        current_turn: "player1",
        player1_committed: false,
        player2_committed: false,
        player1_hits: 0,
        player2_hits: 0,
      });
      return session;
    },
    onSuccess: (session) => {
      queryClient.invalidateQueries({ queryKey: ["gameSessions"] });
      window.location.href = createPageUrl(`ShipPlacement?session=${session.session_id}&player=1`);
    },
  });

  const joinGame = async () => {
    const target = joinSessionId.trim();
    if (!target) return;
    const existing = sessions.find(s => s.session_id === target);
    if (existing && existing.status === "waiting") {
      gameStore.sessions.update(existing.id, {
        player2: "player2",
        status: "placement",
      });
      window.location.href = createPageUrl(`ShipPlacement?session=${target}&player=2`);
    }
  };

  const activeSessions = sessions.filter(s => s.status === "waiting");
  const inProgressSessions = sessions.filter(s => s.status === "battle" || s.status === "placement");

  return (
    <div className="min-h-screen p-4 md:p-8">
      {/* Hero */}
      <div className="max-w-4xl mx-auto mb-12">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="text-center mb-12"
        >
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 text-xs font-medium mb-6">
            <Sparkles className="w-3.5 h-3.5" />
            Zero-Knowledge Battleship on Stellar
          </div>
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight mb-4">
            <span className="bg-gradient-to-r from-white via-cyan-200 to-blue-400 bg-clip-text text-transparent">
              Phantom Fleet
            </span>
          </h1>
          <p className="text-slate-400 text-base md:text-lg max-w-xl mx-auto leading-relaxed">
            Battle opponents with cryptographic guarantees. Every shot is proven, 
            every board is hidden — powered by ZK proofs on Stellar.
          </p>
        </motion.div>

        {/* Action cards */}
        <div className="grid md:grid-cols-2 gap-4 mb-10">
          {/* Create Game */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="bg-gradient-to-br from-[#0f1629] to-[#0f1629]/80 border border-cyan-500/15 rounded-2xl p-6 hover:border-cyan-500/30 transition-all group"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl bg-cyan-500/10 flex items-center justify-center group-hover:bg-cyan-500/20 transition-colors">
                <Plus className="w-6 h-6 text-cyan-400" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">Create Game</h2>
                <p className="text-xs text-slate-500">Start a new session and invite an opponent</p>
              </div>
            </div>
            <Button
              onClick={() => createGameMutation.mutate()}
              disabled={createGameMutation.isPending}
              className="w-full bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-semibold h-11 text-sm shadow-lg shadow-cyan-500/20"
            >
              {createGameMutation.isPending ? (
                <span className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Creating...
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <Anchor className="w-4 h-4" />
                  Launch New Game
                </span>
              )}
            </Button>
          </motion.div>

          {/* Join Game */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="bg-gradient-to-br from-[#0f1629] to-[#0f1629]/80 border border-cyan-500/15 rounded-2xl p-6 hover:border-cyan-500/30 transition-all group"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 flex items-center justify-center group-hover:bg-blue-500/20 transition-colors">
                <LogIn className="w-6 h-6 text-blue-400" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">Join Game</h2>
                <p className="text-xs text-slate-500">Enter a session ID to join an existing game</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Input
                value={joinSessionId}
                onChange={(e) => setJoinSessionId(e.target.value)}
                placeholder="Enter Session ID (e.g. PF-X1Y2Z3)"
                className="flex-1 bg-[#0a0e1a] border-cyan-500/15 text-white placeholder:text-slate-600 h-11"
              />
              <Button
                onClick={joinGame}
                disabled={!joinSessionId.trim()}
                className="bg-blue-600 hover:bg-blue-500 text-white h-11 px-6"
              >
                Join
              </Button>
            </div>
          </motion.div>
        </div>

        {/* Feature cards */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="grid grid-cols-3 gap-3 mb-10"
        >
          {[
            { icon: Shield, label: "ZK Proven", desc: "Every move verified", color: "cyan" },
            { icon: Crosshair, label: "On-Chain", desc: "Stellar Testnet", color: "blue" },
            { icon: Zap, label: "Fast Proofs", desc: "Sub-2s generation", color: "yellow" },
          ].map((feat, i) => (
            <div
              key={i}
              className="bg-[#0f1629]/60 border border-white/5 rounded-xl p-4 text-center"
            >
              <feat.icon className={`w-5 h-5 text-${feat.color}-400 mx-auto mb-2`} />
              <p className="text-xs font-semibold text-white">{feat.label}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{feat.desc}</p>
            </div>
          ))}
        </motion.div>

        {/* Active Sessions */}
        {activeSessions.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
          >
            <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan-400" />
              Open Sessions
            </h3>
            <div className="space-y-2">
              {activeSessions.map((session) => (
                <div
                  key={session.id}
                  className="bg-[#0f1629]/60 border border-cyan-500/10 rounded-xl p-4 flex items-center justify-between group hover:border-cyan-500/25 transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-cyan-500/10 flex items-center justify-center">
                      <Ship className="w-4 h-4 text-cyan-400" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-white font-mono">{session.session_id}</p>
                      <p className="text-[10px] text-slate-500">by {session.player1}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant="outline" className="bg-green-500/10 text-green-400 border-green-500/20 text-[10px]">
                      <Clock className="w-3 h-3 mr-1" />
                      Waiting
                    </Badge>
                    <Button
                      size="sm"
                      onClick={() => {
                        setJoinSessionId(session.session_id);
                        joinGame();
                      }}
                      className="bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/20"
                      variant="outline"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}

        {/* In-progress games */}
        {inProgressSessions.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
            className="mt-6"
          >
            <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-orange-400" />
              Your Active Games
            </h3>
            <div className="space-y-2">
              {inProgressSessions.map((session) => (
                <Link
                  key={session.id}
                  to={createPageUrl(`Battle?session=${session.session_id}`)}
                  className="block bg-[#0f1629]/60 border border-orange-500/10 rounded-xl p-4 hover:border-orange-500/25 transition-all"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-orange-500/10 flex items-center justify-center">
                        <Crosshair className="w-4 h-4 text-orange-400" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-white font-mono">{session.session_id}</p>
                        <p className="text-[10px] text-slate-500">
                          {session.player1} vs {session.player2 || "..."}
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline" className="bg-orange-500/10 text-orange-400 border-orange-500/20 text-[10px]">
                      {session.status === "placement" ? "Placing Ships" : "In Battle"}
                    </Badge>
                  </div>
                </Link>
              ))}
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}