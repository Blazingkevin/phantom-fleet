/**
 * useWallet.js — React hook for Stellar wallet connection.
 *
 * Uses Stellar Wallets Kit for multi-wallet support.
 * Provides: connected, publicKey, connecting, error, connect(), disconnect()
 */

import { useState, useEffect, useCallback, createContext, useContext } from "react";
import {
  connectWallet,
  getWalletAddress,
  disconnectWallet,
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

  // Try to auto-reconnect on mount (if wallet was previously connected)
  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const addr = await getWalletAddress();
        if (addr && !cancelled) {
          setPublicKey(addr);
        }
      } catch {
        // No wallet connected yet — that's fine
      }
    }

    check();
    return () => { cancelled = true; };
  }, []);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const { publicKey: addr } = await connectWallet();
      setPublicKey(addr);
      return addr;
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    await disconnectWallet();
    setPublicKey(null);
    setError(null);
  }, []);

  return {
    publicKey,
    connected: !!publicKey,
    connecting,
    error,
    truncatedAddress: publicKey ? truncateAddress(publicKey) : null,
    connect,
    disconnect,
  };
}

export default useWallet;
