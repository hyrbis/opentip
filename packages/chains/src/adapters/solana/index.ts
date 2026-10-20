import bs58 from "bs58";
import { formatAmount, type Asset, type PaymentIntent } from "@opentip/core";
import type { ChainAdapter, PaymentCheck, PaymentRequest, VerifyContext } from "../../adapter";

/** Circle USDC mint on Solana mainnet. */
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export const SOLANA_ASSETS: readonly Asset[] = [
  { chain: "solana", symbol: "USDC", decimals: 6, contract: USDC_MINT, stable: true },
  { chain: "solana", symbol: "SOL", decimals: 9, stable: false },
];

/**
 * Creates a Solana Pay reference: a random 32-byte public key in base58.
 * Nothing signs with it. It only marks the transaction so the server can find it.
 * Create one fresh reference per intent.
 */
export function createReference(
  randomBytes: (out: Uint8Array) => void = (out) => crypto.getRandomValues(out),
): string {
  const bytes = new Uint8Array(32);
  randomBytes(bytes);
  return bs58.encode(bytes);
}

function validateAddress(address: string): boolean {
  try {
    return bs58.decode(address).length === 32;
  } catch {
    return false;
  }
}

/**
 * Builds a Solana Pay transfer request (https://docs.solanapay.com/spec).
 * `amount` is in token units, not minor units. `spl-token` names the mint for SPL tokens.
 */
function buildPaymentRequest(intent: PaymentIntent): PaymentRequest {
  if (intent.reference === undefined) throw new Error("Solana intent needs a reference");
  const { asset, minor } = intent.money;
  const params = new URLSearchParams();
  params.set("amount", formatAmount(intent.money));
  if (asset.contract) params.set("spl-token", asset.contract);
  params.set("reference", intent.reference);
  params.set("label", "OpenTip");
  params.set("message", `Tip ${intent.id}`);
  const uri = `solana:${intent.recipient}?${params.toString()}`;
  return { uri, qrPayload: uri, exactMinor: minor, memo: intent.reference };
}

interface SignatureInfo {
  signature: string;
  err: unknown | null;
  blockTime?: number | null;
}

interface TokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string };
}

/** Minimal shape of the `getTransaction` result (json encoding) this adapter reads. */
interface SolanaTransaction {
  transaction: { message: { accountKeys: string[] } };
  meta: {
    err: unknown | null;
    preBalances: number[];
    postBalances: number[];
    preTokenBalances?: TokenBalance[];
    postTokenBalances?: TokenBalance[];
  };
}

async function rpc<T>(ctx: VerifyContext, url: string, method: string, params: unknown[]): Promise<T> {
  const res = await ctx.fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`solana rpc ${res.status}`);
  const data = (await res.json()) as { result?: T; error?: { code?: number; message?: string } };
  if (data.error) throw new Error(`solana rpc error: ${data.error.message ?? "unknown"}`);
  return data.result as T;
}

/** Lamport balances come as JSON numbers. Convert them without float math on the result. */
function lamports(n: number | undefined): bigint {
  return BigInt(Math.trunc(n ?? 0));
}

/** Returns how much of the intent asset the recipient received in this transaction. */
function receivedMinor(intent: PaymentIntent, tx: SolanaTransaction): bigint | null {
  const { recipient } = intent;
  const mint = intent.money.asset.contract;
  const { accountKeys } = tx.transaction.message;

  if (!mint) {
    const i = accountKeys.indexOf(recipient);
    if (i === -1) return null;
    return lamports(tx.meta.postBalances[i]) - lamports(tx.meta.preBalances[i]);
  }

  const pre = tx.meta.preTokenBalances ?? [];
  let best: bigint | null = null;
  for (const post of tx.meta.postTokenBalances ?? []) {
    if (post.mint !== mint || post.owner !== recipient) continue;
    const before = pre.find((p) => p.accountIndex === post.accountIndex);
    const delta = BigInt(post.uiTokenAmount.amount) - BigInt(before?.uiTokenAmount.amount ?? "0");
    if (best === null || delta > best) best = delta;
  }
  return best;
}

async function verifyPayment(intent: PaymentIntent, ctx: VerifyContext): Promise<PaymentCheck> {
  if (intent.reference === undefined) return { status: "failed", reason: "intent has no reference" };
  const rpcUrl =
    ctx.rpcUrl ??
    (ctx.network === "testnet" ? "https://api.devnet.solana.com" : "https://api.mainnet-beta.solana.com");

  try {
    const signatures = await rpc<SignatureInfo[]>(ctx, rpcUrl, "getSignaturesForAddress", [
      intent.reference,
      { limit: 10, commitment: "confirmed" },
    ]);

    for (const info of signatures) {
      if (info.err !== null) continue;
      const tx = await rpc<SolanaTransaction | null>(ctx, rpcUrl, "getTransaction", [
        info.signature,
        { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
      ]);
      if (!tx || tx.meta.err !== null) continue;
      const delta = receivedMinor(intent, tx);
      if (delta === null || delta < intent.money.minor) continue;
      const sender = tx.transaction.message.accountKeys[0];
      return {
        status: "confirmed",
        txHash: info.signature,
        observedMinor: delta,
        ...(sender ? { sender } : {}),
      };
    }
    return { status: "pending" };
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
}

export const solanaAdapter: ChainAdapter = {
  chain: "solana",
  family: "solana",
  displayName: "Solana",
  assets: SOLANA_ASSETS,
  // The Solana Pay reference plays the memo role.
  supportsMemo: true,
  createReference: () => createReference(),
  validateAddress,
  normalizeAddress(address) {
    if (!validateAddress(address)) throw new Error("Invalid Solana address");
    return address;
  },
  buildPaymentRequest,
  verifyPayment,
};
