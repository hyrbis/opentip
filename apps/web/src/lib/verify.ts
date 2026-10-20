import { getAdapter } from "@opentip/chains";
import { isExpired, shortId, type IntentStatus, type PaymentIntent } from "@opentip/core";
import { insertTipIfAbsent, markIntent, type IntentRow } from "@opentip/db";
import { getDb } from "./db";

export interface VerifyResult {
  status: IntentStatus;
  txHash?: string;
}

function toPaymentIntent(row: IntentRow): PaymentIntent {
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
  };
}

/** Checks the chain for a payment that matches the intent. Reads only, never signs. */
export async function verifyIntent(row: IntentRow): Promise<VerifyResult> {
  if (row.status !== "pending") return { status: row.status };

  const intent = toPaymentIntent(row);
  const db = getDb();

  // Check the chain before the deadline, so a payment sent in the last minute is not lost.
  const check = await getAdapter(row.chain).verifyPayment(intent, {
    fetch: globalThis.fetch,
    since: row.createdAt,
    ...(process.env.TONAPI_KEY ? { apiKey: process.env.TONAPI_KEY } : {}),
    network: process.env.TON_NETWORK === "testnet" ? "testnet" : "mainnet",
  });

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
