/**
 * stellar.js — Stellar wallet connection + Soroban transaction helpers.
 *
 * Uses Stellar Wallets Kit for multi-wallet support (Freighter, xBull,
 * Albedo, Lobstr, Hana, WalletConnect, etc.).
 */

import * as StellarSdk from "@stellar/stellar-sdk";
import { StellarWalletsKit } from "@creit-tech/stellar-wallets-kit/sdk";
import { SwkAppDarkTheme } from "@creit-tech/stellar-wallets-kit/types";
import { defaultModules } from "@creit-tech/stellar-wallets-kit/modules/utils";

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
    _server = new StellarSdk.rpc.Server(SOROBAN_RPC_URL, {
      allowHttp: SOROBAN_RPC_URL.startsWith("http://"),
    });
  }
  return _server;
}

export function getHorizonServer() {
  return new StellarSdk.Horizon.Server(HORIZON_URL);
}

// ---------------------------------------------------------------------------
// Stellar Wallets Kit
// ---------------------------------------------------------------------------

let _kitInitialized = false;

/**
 * Initialize the Stellar Wallets Kit. Safe to call multiple times.
 */
export function initWalletsKit() {
  if (_kitInitialized) return;
  StellarWalletsKit.init({
    theme: SwkAppDarkTheme,
    modules: defaultModules(),
    network: "TESTNET",
  });
  _kitInitialized = true;
}

/**
 * Open the Wallets Kit auth modal and let the user pick a wallet.
 * Returns the selected wallet address.
 *
 * @returns {Promise<{ publicKey: string }>}
 */
export async function connectWallet() {
  initWalletsKit();
  const { address } = await StellarWalletsKit.authModal();
  return { publicKey: address };
}

/**
 * Get the currently connected address without prompting.
 */
export async function getWalletAddress() {
  try {
    initWalletsKit();
    const { address } = await StellarWalletsKit.getAddress();
    return address || null;
  } catch {
    return null;
  }
}

/**
 * Disconnect the current wallet.
 */
export async function disconnectWallet() {
  try {
    initWalletsKit();
    await StellarWalletsKit.disconnect();
  } catch {
    // ignore
  }
  // Reset init flag so next connect re-initialises cleanly
  _kitInitialized = false;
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
  const { onStatus = () => {}, _retryCount = 0 } = opts;
  const MAX_RETRIES = 2;
  const server = getServer();

  onStatus("simulating");

  // Build the transaction
  const account = await server.getAccount(publicKey);
  let tx = new StellarSdk.TransactionBuilder(account, {
    fee: "10000000", // 1 XLM max fee
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(operation)
    .setTimeout(120)
    .build();

  // Simulate to get resource estimates
  const simResponse = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(simResponse)) {
    const errMsg = simResponse.error || "Transaction simulation failed";
    onStatus("error");
    throw new Error(`Simulation error: ${errMsg}`);
  }

  // Handle restorePreamble — if ledger entries need to be restored first,
  // we must prepend a restore transaction before the main one.
  if (StellarSdk.rpc.Api.isSimulationRestore(simResponse)) {
    console.log("[stellar] Simulation requires ledger entry restoration, preparing restore tx...");
    const restoreAccount = await server.getAccount(publicKey);
    const restoreTx = new StellarSdk.TransactionBuilder(restoreAccount, {
      fee: "10000000",
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .setSorobanData(simResponse.restorePreamble.transactionData.build())
      .addOperation(StellarSdk.Operation.restoreFootprint({}))
      .setTimeout(120)
      .build();

    // Sign and submit restore tx
    initWalletsKit();
    const { signedTxXdr: restoreSignedXdr } = await StellarWalletsKit.signTransaction(
      restoreTx.toXDR(),
      { networkPassphrase: NETWORK_PASSPHRASE, address: publicKey }
    );
    const restoreSigned = StellarSdk.TransactionBuilder.fromXDR(restoreSignedXdr, NETWORK_PASSPHRASE);
    const restoreResult = await server.sendTransaction(restoreSigned);
    // Wait for restore to confirm
    if (restoreResult.status !== "ERROR") {
      for (let i = 0; i < 30; i++) {
        await sleep(2000);
        const r = await server.getTransaction(restoreResult.hash);
        if (r.status !== "NOT_FOUND") break;
      }
    }
    console.log("[stellar] Restore tx submitted:", restoreResult.hash);
    // Re-simulate after restore
    const account2 = await server.getAccount(publicKey);
    const tx2 = new StellarSdk.TransactionBuilder(account2, {
      fee: "10000000",
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(operation)
      .setTimeout(120)
      .build();
    const simResponse2 = await server.simulateTransaction(tx2);
    if (StellarSdk.rpc.Api.isSimulationError(simResponse2)) {
      throw new Error(`Simulation error after restore: ${simResponse2.error}`);
    }
    // Use the new sim response and tx for assembly
    Object.assign(simResponse, simResponse2);
    tx = tx2;
  }

  // Log simulation details for debugging
  console.log("[stellar] Simulation success. minResourceFee:", simResponse.minResourceFee,
    "cost:", simResponse.cost);

  // Assemble the transaction with simulation results
  const assembledBuilder = StellarSdk.rpc.assembleTransaction(tx, simResponse);

  // Bump Soroban resource limits to handle ledger-state drift
  // between simulation and execution. Critical for ZK verifier cross-contract calls.
  try {
    // simResponse.transactionData is a SorobanDataBuilder (has .build(), NOT .toXDR())
    const sorobanData = simResponse.transactionData.build();
    const resources = sorobanData.resources();
    const origInstr = resources.instructions();
    const origRead = resources.diskReadBytes();
    const origWrite = resources.writeBytes();

    // 50% bump for CPU (ZK pairing is very compute-heavy), 30% for I/O
    const bumpCpu = (val) => Math.ceil(Number(val || 0) * 1.50);
    const bumpIo = (val) => Math.ceil(Number(val || 0) * 1.30);
    resources.instructions(bumpCpu(origInstr));
    resources.diskReadBytes(bumpIo(origRead));
    resources.writeBytes(bumpIo(origWrite));

    // Bump the resource fee by 50% to cover the increased CPU
    const origFee = Number(sorobanData.resourceFee().toString());
    const newFee = Math.ceil(origFee * 1.50);
    sorobanData.resourceFee(StellarSdk.xdr.Int64.fromString(String(newFee)));

    assembledBuilder.setSorobanData(sorobanData);
    console.log(`[stellar] Resource bump: instr ${origInstr}→${resources.instructions()}, read ${origRead}→${resources.diskReadBytes()}, write ${origWrite}→${resources.writeBytes()}, fee ${origFee}→${newFee}`);
  } catch (e) {
    console.warn("[stellar] Could not bump resources:", e.message);
  }

  const assembled = assembledBuilder.build();

  // Log the final transaction details for debugging
  try {
    const envV1 = assembled.toEnvelope().v1().tx();
    const extSwitch = envV1.ext().switch();
    if (extSwitch === 1) {
      const sd = envV1.ext().sorobanData();
      const r = sd.resources();
      console.log(`[stellar] Final tx: fee=${envV1.fee()}, resourceFee=${sd.resourceFee().toString()}, instr=${r.instructions()}, read=${r.diskReadBytes()}, write=${r.writeBytes()}`);
    }
  } catch(e) { /* ignore */ }

  onStatus("signing");

  // Sign with Stellar Wallets Kit (supports all connected wallets)
  initWalletsKit();
  const { signedTxXdr } = await StellarWalletsKit.signTransaction(
    assembled.toXDR(),
    {
      networkPassphrase: NETWORK_PASSPHRASE,
      address: publicKey,
    }
  );

  const signedTx = StellarSdk.TransactionBuilder.fromXDR(
    signedTxXdr,
    NETWORK_PASSPHRASE
  );

  onStatus("submitting");

  // Submit
  const sendResult = await server.sendTransaction(signedTx);

  if (sendResult.status === "ERROR") {
    // Decode the error for better diagnostics
    const errXdr = sendResult.errorResult?.toXDR("base64") || "";
    let isBadSeq = false;
    let errorDetail = errXdr;
    try {
      const txResult = StellarSdk.xdr.TransactionResult.fromXDR(errXdr, "base64");
      const code = txResult.result().switch();
      isBadSeq = code.value === -5; // txBadSeq
      errorDetail = `${code.name} (${code.value}), feeCharged=${txResult.feeCharged().toString()}`;
      console.error("[stellar] Transaction rejected:", errorDetail);
    } catch (decodeErr) {
      console.error("[stellar] Transaction rejected (could not decode):", errXdr);
    }

    if (isBadSeq && _retryCount < MAX_RETRIES) {
      console.warn(`[stellar] txBadSeq — retrying (${_retryCount + 1}/${MAX_RETRIES}) after delay...`);
      await sleep(3000);
      return signAndSubmit(publicKey, operation, { ...opts, _retryCount: _retryCount + 1 });
    }

    onStatus("error");
    throw new Error(
      `Submission error${isBadSeq ? " (bad sequence number — try again)" : ""}: ${errXdr}`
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
  if (StellarSdk.rpc.Api.isSimulationError(sim)) {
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
