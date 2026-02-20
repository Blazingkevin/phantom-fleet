import React, { useState } from "react";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import {
  Anchor,
  Crosshair,
  Ship,
  Shield,
  Menu,
  X,
  Wallet,
  LogOut,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWallet } from "@/hooks/useWallet";

const navItems = [
  { name: "Lobby", icon: Anchor, page: "Lobby" },
  { name: "Battle", icon: Crosshair, page: "Battle" },
  { name: "Proof Log", icon: Shield, page: "ProofLog" },
];

function WalletButton() {
  const { connected, publicKey, connecting, truncatedAddress, connect, disconnect, freighterAvailable } = useWallet();

  if (connected) {
    return (
      <div>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-green-400 shadow-lg shadow-green-400/50" />
            <span className="text-xs text-green-300 font-mono">{truncatedAddress}</span>
          </div>
          <button
            onClick={disconnect}
            className="text-slate-500 hover:text-white transition-colors"
            title="Disconnect"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="text-[9px] text-slate-600 text-center">
          Stellar Testnet
        </p>
      </div>
    );
  }

  return (
    <div>
      <Button
        onClick={connect}
        disabled={connecting}
        className="w-full bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/20"
        variant="outline"
      >
        {connecting ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            Connecting...
          </>
        ) : (
          <>
            <Wallet className="w-4 h-4 mr-2" />
            Connect Wallet
          </>
        )}
      </Button>
      {!freighterAvailable && (
        <p className="text-[9px] text-yellow-500/70 text-center mt-2">
          <a href="https://www.freighter.app/" target="_blank" rel="noopener noreferrer" className="underline">
            Install Freighter
          </a>{" "}
          to connect
        </p>
      )}
    </div>
  );
}

export default function Layout({ children, currentPageName }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#0a0e1a] text-white flex">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
      `}</style>

      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 h-screen w-64 bg-[#0f1629]/95 backdrop-blur-xl border-r border-cyan-500/10 z-50 flex flex-col transition-transform duration-300 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Logo */}
        <div className="p-6 border-b border-cyan-500/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <Ship className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight bg-gradient-to-r from-cyan-300 to-blue-400 bg-clip-text text-transparent">
                Phantom Fleet
              </h1>
              <p className="text-[10px] uppercase tracking-[0.2em] text-cyan-500/50 font-medium">
                ZK Battleship
              </p>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const isActive = currentPageName === item.page;
            return (
              <Link
                key={item.page}
                to={createPageUrl(item.page)}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 group ${
                  isActive
                    ? "bg-cyan-500/10 text-cyan-300 shadow-lg shadow-cyan-500/5"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                <item.icon
                  className={`w-4.5 h-4.5 transition-colors ${
                    isActive ? "text-cyan-400" : "text-slate-500 group-hover:text-cyan-400/60"
                  }`}
                />
                {item.name}
                {isActive && (
                  <div className="ml-auto w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-lg shadow-cyan-400/50" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Wallet section */}
        <div className="p-4 border-t border-cyan-500/10">
          <WalletButton />
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 min-h-screen">
        {/* Mobile header */}
        <div className="lg:hidden flex items-center justify-between p-4 border-b border-cyan-500/10 bg-[#0f1629]/80 backdrop-blur-xl sticky top-0 z-30">
          <button onClick={() => setSidebarOpen(true)} className="text-slate-400 hover:text-white">
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <Ship className="w-4 h-4 text-cyan-400" />
            <span className="text-sm font-bold bg-gradient-to-r from-cyan-300 to-blue-400 bg-clip-text text-transparent">
              Phantom Fleet
            </span>
          </div>
          <div className="w-5" />
        </div>

        {/* Page content */}
        <div className="relative">
          <div className="scanline-overlay absolute inset-0 z-10" />
          <div className="relative z-20">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}