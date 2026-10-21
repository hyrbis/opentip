import { getAdapter } from "@opentip/chains";
import {
  isExpired,
  shortId,
  type ChainId,
  type IntentStatus,
  type PaymentIntent,
} from "@opentip/core";
import type { VerifyContext } from "@opentip/chains";
import { insertTipIfAbsent, markIntent, type IntentRow } from "@opentip/db";
import { getDb } from "./db";

export interface VerifyResult {
  status: IntentStatus;
  txHash?: string;
}

export function toPaymentIntent(row: IntentRow): PaymentIntent {
  const asset = getAdapter(row.chain).assets.find(
    (a) => a.symbol === row.assetSymbol && (a.contract ?? null) === (row.assetContract ?? null),
  );
  if (!asset) throw new Error(`Unknown asset ${row.chain}/${row.assetSymbol}`);
  return {
    id: row.id,
    venueId: row.venueId,
    staffId: row.staffId,
    recipient: row.recipient,
    money: { asset, minor: row.amountMinor },
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    status: row.status,
    ...(row.tag !== null ? { tag: row.tag } : {}),
    ...(row.reference !== null ? { reference: row.reference } : {}),
    ...(row.feeMinor > 0n ? { feeMinor: row.feeMinor } : {}),
  };
}

/** Indexer settings per chain. Keys and RPC URLs come from the server environment only. */
function verifyContext(chain: ChainId, since: Date): VerifyContext {
  const env = process.env;
  const ctx: VerifyContext = { fetch: globalThis.fetch, since };
  const testnet = (flag: string | undefined) => (flag === "testnet" ? "testnet" : "mainnet");
  switch (chain) {
    case "ton":
      if (env.TONAPI_KEY) ctx.apiKey = env.TONAPI_KEY;
      ctx.network = testnet(env.TON_NETWORK);
      break;
    case "tron":
      if (env.TRONGRID_API_KEY) ctx.apiKey = env.TRONGRID_API_KEY;
      ctx.network = testnet(env.TRON_NETWORK);
      break;
    case "solana":
      if (env.SOLANA_RPC_URL) ctx.rpcUrl = env.SOLANA_RPC_URL;
      ctx.network = testnet(env.SOLANA_NETWORK);
      break;
    case "base":
      if (env.EVM_RPC_URL_BASE) ctx.rpcUrl = env.EVM_RPC_URL_BASE;
      break;
    case "polygon":
      if (env.EVM_RPC_URL_POLYGON) ctx.rpcUrl = env.EVM_RPC_URL_POLYGON;
      break;
    case "arbitrum":
      if (env.EVM_RPC_URL_ARBITRUM) ctx.rpcUrl = env.EVM_RPC_URL_ARBITRUM;
      break;
  }
  return ctx;
}

/** Checks the chain for a payment that matches the intent. Reads only, never signs. */
export async function verifyIntent(row: IntentRow): Promise<VerifyResult> {
  if (row.status !== "pending") return { status: row.status };

  const intent = toPaymentIntent(row);
  const db = getDb();

  // Check the chain before the deadline, so a payment sent in the last minute is not lost.
  const check = await getAdapter(row.chain).verifyPayment(
    intent,
    verifyContext(row.chain, row.createdAt),
  );

  if (check.status === "confirmed") {
    await insertTipIfAbsent(db, {
      id: shortId(),
      intentId: row.id,
      staffId: row.staffId,
      venueId: row.venueId,
      chain: row.chain,
      assetSymbol: row.assetSymbol,
      decimals: row.decimals,
      amountMinor: check.observedMinor,
      txHash: check.txHash,
      sender: check.sender ?? null,
      unmatched: false,
    });
    await markIntent(db, row.id, "confirmed");
    return { status: "confirmed", txHash: check.txHash };
  }

  if (check.status === "failed") {
    // Indexer errors are transient. Keep the intent pending and retry on the next poll.
    console.warn(`verifyIntent ${row.id}: ${check.reason}`);
    return { status: "pending" };
  }

  if (isExpired(intent)) {
    await markIntent(db, row.id, "expired");
    return { status: "expired" };
  }
  return { status: "pending" };
}
