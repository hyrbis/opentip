import bs58 from "bs58";
import { sha256 } from "@noble/hashes/sha2.js";
import { matchTransfers, tagAmount, type Asset, type IncomingTransfer, type PaymentIntent } from "@opentip/core";
import type { ChainAdapter, PaymentCheck, PaymentRequest, VerifyContext } from "../../adapter";

/** Tether USD TRC-20 contract on Tron mainnet. */
export const USDT_TRC20 = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

// Native TRX is out of scope: TronGrid has no cheap "incoming TRX by amount" query.
export const TRON_ASSETS: readonly Asset[] = [
  { chain: "tron", symbol: "USDT", decimals: 6, contract: USDT_TRC20, stable: true },
];

/** Tron mainnet address prefix byte. */
const TRON_PREFIX = 0x41;

/** Checks a base58check address: 25 bytes, prefix 0x41, double SHA-256 checksum. */
function validateAddress(address: string): boolean {
  let bytes: Uint8Array;
  try {
    bytes = bs58.decode(address);
  } catch {
    return false;
  }
  if (bytes.length !== 25 || bytes[0] !== TRON_PREFIX) return false;
  const checksum = sha256(sha256(bytes.subarray(0, 21)));
  for (let i = 0; i < 4; i++) {
    if (bytes[21 + i] !== checksum[i]) return false;
  }
  return true;
}

/** Tron base58 addresses have one canonical form, so the input comes back unchanged. */
function normalizeAddress(address: string): string {
  if (!validateAddress(address)) throw new Error("Invalid Tron address");
  return address;
}

/** Tron has no memo, so the tagged amount identifies the intent. */
function exactAmount(intent: PaymentIntent): bigint {
  if (intent.tag === undefined) throw new Error("Tron intent needs an amount tag");
  return tagAmount(intent.money.minor, intent.tag);
}

/**
 * Tron has no common wallet link scheme. The QR carries the bare address and
 * the guest page shows the exact tagged amount to send.
 */
function buildPaymentRequest(intent: PaymentIntent): PaymentRequest {
  return { qrPayload: intent.recipient, exactMinor: exactAmount(intent) };
}

/** Minimal shape of the TronGrid `/v1/accounts/{id}/transactions/trc20` response this adapter reads. */
interface TronGridTrc20 {
  success?: boolean;
  data: Array<{
    transaction_id: string;
    token_info: { address: string };
    from: string;
    to: string;
    type: string;
    value: string;
    block_timestamp: number;
  }>;
}

/** Confirmed TRC-20 transfers of one token to one account, from TronGrid. */
async function listIncoming(recipient: string, asset: Asset, ctx: VerifyContext): Promise<IncomingTransfer[]> {
  const base = ctx.network === "testnet" ? "https://nile.trongrid.io" : "https://api.trongrid.io";
  const contract = asset.contract;
  if (!contract) throw new Error("Native TRX is not supported");
  const url =
    `${base}/v1/accounts/${recipient}/transactions/trc20` +
    `?only_to=true&only_confirmed=true&limit=100&min_timestamp=${ctx.since.getTime()}` +
    `&contract_address=${contract}`;
  const headers: Record<string, string> = ctx.apiKey ? { "TRON-PRO-API-KEY": ctx.apiKey } : {};

  const res = await ctx.fetch(url, { headers });
  if (!res.ok) throw new Error(`trongrid ${res.status}`);
  const body = (await res.json()) as TronGridTrc20;

  const out: IncomingTransfer[] = [];
  for (const tx of body.data) {
    if (tx.type !== "Transfer") continue;
    if (tx.to !== recipient) continue;
    if (tx.token_info.address !== contract) continue;
    out.push({
      txHash: tx.transaction_id,
      amountMinor: BigInt(tx.value),
      sender: tx.from,
      timestamp: new Date(tx.block_timestamp),
    });
  }
  return out;
}

/** One-intent check on top of `listIncoming`. The tag in the last digits identifies the intent. */
async function verifyPayment(intent: PaymentIntent, ctx: VerifyContext): Promise<PaymentCheck> {
  let transfers: IncomingTransfer[];
  try {
    transfers = await listIncoming(intent.recipient, intent.money.asset, ctx);
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
  const hit = matchTransfers([intent], transfers).matched[0];
  if (!hit) return { status: "pending" };
  return {
    status: "confirmed",
    txHash: hit.transfer.txHash,
    observedMinor: hit.transfer.amountMinor,
    ...(hit.transfer.sender ? { sender: hit.transfer.sender } : {}),
  };
}

export const tronAdapter: ChainAdapter = {
  chain: "tron",
  family: "tron",
  displayName: "Tron",
  assets: TRON_ASSETS,
  supportsMemo: false,
  validateAddress,
  normalizeAddress,
  buildPaymentRequest,
  listIncoming,
  verifyPayment,
};
