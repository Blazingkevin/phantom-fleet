import React, { useState, useEffect } from "react";
import { useWallet } from "@/hooks/useWallet";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { motion } from "framer-motion";
import {
  Anchor,
  Plus,
  LogIn,
  LogOut,
  Users,
  Shield,
  Crosshair,
  Clock,
  Zap,
  Ship,
  ChevronRight,
  Sparkles,
  Wallet,
  Copy,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { CONTRACT_ID } from "@/lib/stellar";

/**
 * Lobby — Create or join a Phantom Fleet game.
 *
 * Flow:
 *  1. Player 1 picks a numeric session ID, creates the game (stored locally).
 *  2. Player 1 shares the session ID with Player 2.
 *  3. Player 2 enters the session ID and joins.
 *  4. Both players navigate to ShipPlacement.
 *  5. start_game is called on-chain once both boards are committed.
 */

const LOCAL_SESSIONS_KEY = "pf_lobby_sessions";

function loadLocalSessions() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_SESSIONS_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveLocalSessions(sessions) {
  localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(sessions));
}

function addLocalSession(session) {
  const sessions = loadLocalSessions();
  const existing = sessions.findIndex((s) => s.session_id === session.session_id);
  if (existing >= 0) {
    sessions[existing] = { ...sessions[existing], ...session };
  } else {
    sessions.unshift(session);
  }
  saveLocalSessions(sessions);
  return sessions;
}

export default function Lobby() {
  const { connected, publicKey, connect, disconnect, connecting } = useWallet();
  const [joinSessionId, setJoinSessionId] = useState("");
  const [copied, setCopied] = useState(false);
  const [sessions, setSessions] = useState(loadLocalSessions);
  const queryClient = useQueryClient();
  const isOnChain = !!CONTRACT_ID;

  useEffect(() => {
    setSessions(loadLocalSessions());
  }, []);

  const generateSessionId = () => Math.floor(Math.random() * 900000) + 100000;

  const createGameMutation = useMutation({
    mutationFn: async () => {
      if (!connected) throw new Error("Connect wallet first");
      const sessionId = generateSessionId();
      const session = {
        session_id: sessionId,
        player1: publicKey,
        player2: null,
        status: "waiting",
        created_at: Date.now(),
      };
      addLocalSession(session);
      return session;
    },
    onSuccess: (session) => {
      setSessions(loadLocalSessions());
      toast.success(`Game #${session.session_id} created! Share the ID with your opponent.`);
      window.location.href = createPageUrl(
        `ShipPlacement?session=${session.session_id}`
      );
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const joinGame = async () => {
    if (!connected) {
      toast.error("Connect your wallet first");
      return;
    }
    const target = parseInt(joinSessionId.trim());
    if (!target || isNaN(target)) {
      toast.error("Enter a valid numeric session ID");
      return;
    }

    const localSession = sessions.find((s) => s.session_id === target);
    if (localSession && localSession.player1 === publicKey) {
      window.location.href = createPageUrl(`ShipPlacement?session=${target}`);
      return;
    }

    const session = {
      session_id: target,
      player1: localSession?.player1 || "unknown",
      player2: publicKey,
      status: "placement",
      created_at: localSession?.created_at || Date.now(),
    };
    addLocalSession(session);
    setSessions(loadLocalSessions());

    toast.success(`Joined game #${target}!`);
    window.location.href = createPageUrl(`ShipPlacement?session=${target}`);
  };

  const copySessionId = (id) => {
    navigator.clipboard.writeText(String(id));
    setCopied(id);
    setTimeout(() => setCopied(false), 2000);
    toast.success("Session ID copied!");
  };

  const mySessions = connected
    ? sessions.filter((s) => s.player1 === publicKey || s.player2 === publicKey)
    : [];
  const waitingSessions = mySessions.filter((s) => s.status === "waiting");
  const activeSessions = mySessions.filter(
    (s) => s.status === "placement" || s.status === "battle" || s.status === "active"
  );

  return (
    <div className="min-h-screen p-4 md:p-8">
      <div className="max-w-4xl mx-auto mb-12">
        {/* Hero */}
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

        {/* Wallet connection prompt */}
        {!connected && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="bg-gradient-to-br from-[#0f1629] to-[#0f1629]/80 border border-cyan-500/20 rounded-2xl p-8 mb-10 text-center"
          >
            <Wallet className="w-10 h-10 text-cyan-400 mx-auto mb-4" />
            <h2 className="text-lg font-bold text-white mb-2">Connect Your Wallet</h2>
            <p className="text-sm text-slate-400 mb-6 max-w-md mx-auto">
              Connect your Stellar wallet to create or join a game.
              Each player needs their own wallet address.
            </p>
            <Button
              onClick={connect}
              disabled={connecting}
              className="bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-semibold h-12 px-8 shadow-lg shadow-cyan-500/20"
            >
              {connecting ? (
                <span className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Connecting...
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <Wallet className="w-4 h-4" />
                  Connect Wallet
                </span>
              )}
            </Button>
          </motion.div>
        )}

        {/* Connected wallet info */}
        {connected && publicKey && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="bg-green-500/5 border border-green-500/15 rounded-xl p-3 mb-6 flex items-center justify-between"
          >
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
              <span className="text-xs text-green-300 font-medium">Connected</span>
              <span className="text-xs text-slate-500 font-mono">
                {publicKey.slice(0, 6)}...{publicKey.slice(-4)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {!isOnChain && (
                <Badge variant="outline" className="bg-yellow-500/10 text-yellow-400 border-yellow-500/20 text-[10px]">
                  Offline Mode
                </Badge>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-slate-500 hover:text-red-400 hover:bg-red-500/10 text-[10px]"
                onClick={disconnect}
              >
                <LogOut className="w-3 h-3 mr-1" />
                Disconnect
              </Button>
            </div>
          </motion.div>
        )}

        {/* Action cards */}
        {connected && (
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
                  <p className="text-xs text-slate-500">Start a new session and share the ID</p>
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
                  placeholder="Enter Session ID (e.g. 123456)"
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
        )}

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
            { icon: Zap, label: "Fast Proofs", desc: "Browser-side proving", color: "yellow" },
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

        {/* Waiting sessions */}
        {connected && waitingSessions.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
          >
            <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan-400" />
              Your Open Sessions
            </h3>
            <div className="space-y-2">
              {waitingSessions.map((session) => (
                <div
                  key={session.session_id}
                  className="bg-[#0f1629]/60 border border-cyan-500/10 rounded-xl p-4 flex items-center justify-between group hover:border-cyan-500/25 transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-cyan-500/10 flex items-center justify-center">
                      <Ship className="w-4 h-4 text-cyan-400" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-white font-mono">#{session.session_id}</p>
                      <p className="text-[10px] text-slate-500">Waiting for opponent</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="bg-green-500/10 text-green-400 border-green-500/20 text-[10px]">
                      <Clock className="w-3 h-3 mr-1" />
                      Waiting
                    </Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 px-2 border-cyan-500/20 text-cyan-400"
                      onClick={() => copySessionId(session.session_id)}
                    >
                      {copied === session.session_id ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        window.location.href = createPageUrl(
                          `ShipPlacement?session=${session.session_id}`
                        );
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

        {/* Active games */}
        {connected && activeSessions.length > 0 && (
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
              {activeSessions.map((session) => (
                <Link
                  key={session.session_id}
                  to={createPageUrl(
                    session.status === "placement"
                      ? `ShipPlacement?session=${session.session_id}`
                      : `Battle?session=${session.session_id}`
                  )}
                  className="block bg-[#0f1629]/60 border border-orange-500/10 rounded-xl p-4 hover:border-orange-500/25 transition-all"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-orange-500/10 flex items-center justify-center">
                        <Crosshair className="w-4 h-4 text-orange-400" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-white font-mono">#{session.session_id}</p>
                        <p className="text-[10px] text-slate-500">
                          {session.player1 === publicKey ? "You created" : "You joined"}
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