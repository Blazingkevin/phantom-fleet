/**
 * stellar.js — Stellar wallet connection + Soroban transaction helpers.
 *
 * Supports Freighter browser extension. Falls back to manual signing
 * for dev/testing scenarios.
 */

import * as StellarSdk from "@stellar/stellar-sdk";
import freighterApi from "@stellar/freighter-api";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const NETWORK = "TESTNET";
const NETWORK_PASSPHRASE = StellarSdk.Networks.TESTNET;
const SOROBAN_RPC_URL =
  import.meta.env.VITE_SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org";
const HORIZON_URL =
  import.meta.env.VITE_HORIZON_URL || "https://horizon-testnet.stellar.org";

// Contract addresses — set via env or fallback to empty (fill after deploy)
export const CONTRACT_ID =
  import.meta.env.VITE_PHANTOM_FLEET_CONTRACT || "";
export const GAME_HUB_ID =
  import.meta.env.VITE_GAME_HUB_CONTRACT ||
  "CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG";

// ---------------------------------------------------------------------------
// Soroban RPC / Server
// ---------------------------------------------------------------------------

let _server = null;
export function getServer() {
  if (!_server) {
    _server = new StellarSdk.SorobanRpc.Server(SOROBAN_RPC_URL, {
      allowHttp: SOROBAN_RPC_URL.startsWith("http://"),
    });
  }
  return _server;
}

export function getHorizonServer() {
  return new StellarSdk.Horizon.Server(HORIZON_URL);
}

// ---------------------------------------------------------------------------
// Freighter Wallet
// ---------------------------------------------------------------------------

/**
 * Check whether the Freighter browser extension is available.
 */
export async function isFreighterAvailable() {
  try {
    const result = await freighterApi.isConnected();
    return result.isConnected;
  } catch {
    return false;
  }
}

/**
 * Connect to Freighter and get the user's public key.
 * Prompts the user for permission if not already granted.
 *
 * @returns {{ publicKey: string, networkDetails: object }}
 */
export async function connectWallet() {
  const { address, error } = await freighterApi.requestAccess();
  if (error) {
    throw new Error(`Freighter error: ${error}`);
  }
  return { publicKey: address };
}

/**
 * Get the currently connected address without prompting.
 */
export async function getWalletAddress() {
  try {
    const { address } = await freighterApi.getAddress();
    return address || null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Transaction Building
// ---------------------------------------------------------------------------

/**
 * Build, simulate, sign (via Freighter), and submit a Soroban transaction.
 *
 * @param {string} publicKey  Signer's public key
 * @param {StellarSdk.xdr.Operation} operation  A single Soroban invokeHostFunction op
 * @param {object} [opts]
 * @param {Function} [opts.onStatus]  Callback for status updates: 'simulating' | 'signing' | 'submitting' | 'confirmed' | 'error'
 * @returns {{ hash: string, result: any }}
 */
export async function signAndSubmit(publicKey, operation, opts = {}) {
  const { onStatus = () => {} } = opts;
  const server = getServer();

  onStatus("simulating");

  // Build the transaction
  const account = await server.getAccount(publicKey);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "10000000", // 1 XLM max fee
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(120)
    .build();

  // Simulate to get resource estimates
  const simResponse = await server.simulateTransaction(tx);
  if (StellarSdk.SorobanRpc.Api.isSimulationError(simResponse)) {
    const errMsg = simResponse.error || "Transaction simulation failed";
    onStatus("error");
    throw new Error(`Simulation error: ${errMsg}`);
  }

  // Assemble the transaction with simulation results
  const assembled = StellarSdk.SorobanRpc.assembleTransaction(
    tx,
    simResponse
  ).build();

  onStatus("signing");

  // Sign with Freighter
  const { signedTxXdr, error: signError } = await freighterApi.signTransaction(
    assembled.toXDR(),
    {
      networkPassphrase: NETWORK_PASSPHRASE,
      address: publicKey,
    }
  );
  if (signError) {
    onStatus("error");
    throw new Error(`Signing error: ${signError}`);
  }

  const signedTx = StellarSdk.TransactionBuilder.fromXDR(
    signedTxXdr,
    NETWORK_PASSPHRASE
  );

  onStatus("submitting");

  // Submit
  const sendResult = await server.sendTransaction(signedTx);

  if (sendResult.status === "ERROR") {
    onStatus("error");
    throw new Error(
      `Submission error: ${sendResult.errorResult?.toXDR("base64") || "unknown"}`
    );
  }

  // Poll for confirmation
  const txHash = sendResult.hash;
  let getResult;
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    getResult = await server.getTransaction(txHash);
    if (getResult.status !== "NOT_FOUND") break;
  }

  if (!getResult || getResult.status === "NOT_FOUND") {
    onStatus("error");
    throw new Error("Transaction not found after 60 seconds");
  }

  if (getResult.status === "FAILED") {
    onStatus("error");
    throw new Error(
      `Transaction failed: ${getResult.resultXdr?.toXDR("base64") || "unknown"}`
    );
  }

  onStatus("confirmed");
  return {
    hash: txHash,
    result: getResult,
    explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
  };
}

// ---------------------------------------------------------------------------
// Soroban Contract Call Helpers
// ---------------------------------------------------------------------------

/**
 * Call a read-only Soroban contract method (no signing needed).
 *
 * @param {string} contractId  Contract address
 * @param {string} method  Method name
 * @param {Array} args  xdr.ScVal arguments
 * @returns {StellarSdk.xdr.ScVal}
 */
export async function callReadOnly(contractId, method, args = []) {
  const server = getServer();
  const contract = new StellarSdk.Contract(contractId);
  const account = new StellarSdk.Account(
    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    "0"
  );
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (StellarSdk.SorobanRpc.Api.isSimulationError(sim)) {
    throw new Error(`Read-only call failed: ${sim.error}`);
  }
  return sim.result?.retval;
}

/**
 * Build an invokeHostFunction operation for a contract call.
 *
 * @param {string} contractId
 * @param {string} method
 * @param {Array} args  xdr.ScVal arguments
 * @returns {StellarSdk.xdr.Operation}
 */
export function buildContractOp(contractId, method, args = []) {
  const contract = new StellarSdk.Contract(contractId);
  return contract.call(method, ...args);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function truncateAddress(address, start = 4, end = 4) {
  if (!address || address.length < start + end + 3) return address;
  return `${address.slice(0, start)}...${address.slice(-end)}`;
}

export function getStellarExplorerLink(txHash) {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export { StellarSdk, NETWORK, NETWORK_PASSPHRASE, SOROBAN_RPC_URL };
