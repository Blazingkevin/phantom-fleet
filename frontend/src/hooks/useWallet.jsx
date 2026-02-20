/**
 * useWallet.js — React hook for Stellar Freighter wallet connection.
 *
 * Provides: connected, publicKey, connecting, error, connect(), disconnect()
 * Auto-detects Freighter on mount.
 */

import { useState, useEffect, useCallback, createContext, useContext } from "react";
import {
  isFreighterAvailable,
  connectWallet,
  getWalletAddress,
  truncateAddress,
} from "@/lib/stellar";

// ---------------------------------------------------------------------------
// Wallet Context (shared across the app)
// ---------------------------------------------------------------------------

const WalletContext = createContext(null);

export function WalletProvider({ children }) {
  const wallet = useWalletInternal();
  return (
    <WalletContext.Provider value={wallet}>
      {children}
    </WalletContext.Provider>
  );
}

/**
 * Use the wallet state from context.
 */
export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useWallet must be used within a WalletProvider");
  }
  return ctx;
}

// ---------------------------------------------------------------------------
// Internal hook implementation
// ---------------------------------------------------------------------------

function useWalletInternal() {
  const [publicKey, setPublicKey] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState(null);
  const [freighterAvailable, setFreighterAvailable] = useState(false);

  // Check Freighter availability and auto-reconnect on mount
  useEffect(() => {
    let cancelled = false;

    async function check() {
      const available = await isFreighterAvailable();
      if (cancelled) return;
      setFreighterAvailable(available);

      if (available) {
        // Try to get existing connection
        const addr = await getWalletAddress();
        if (addr && !cancelled) {
          setPublicKey(addr);
        }
      }
    }

    check();
    return () => { cancelled = true; };
  }, []);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      if (!freighterAvailable) {
        throw new Error(
          "Freighter wallet not detected. Install it from freighter.app"
        );
      }
      const { publicKey: addr } = await connectWallet();
      setPublicKey(addr);
      return addr;
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setConnecting(false);
    }
  }, [freighterAvailable]);

  const disconnect = useCallback(() => {
    setPublicKey(null);
    setError(null);
  }, []);

  return {
    publicKey,
    connected: !!publicKey,
    connecting,
    error,
    freighterAvailable,
    truncatedAddress: publicKey ? truncateAddress(publicKey) : null,
    connect,
    disconnect,
  };
}

export default useWallet;
