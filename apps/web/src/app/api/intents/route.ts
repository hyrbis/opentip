import { NextResponse } from "next/server";
import { getAdapter, listAdapters } from "@opentip/chains";
import {
  computeServiceFee,
  createIntent,
  defaultFeePolicy,
  formatAmount,
  parseAmount,
  pickFreeTag,
  type ChainId,
} from "@opentip/core";
import { countOpenIntents, findStaffForGuest, insertIntent, listOpenTags } from "@opentip/db";
import { getDb } from "@/lib/db";
import { allow, clientKey } from "@/lib/rate-limit";
import { chainNetwork, payableAssets, treasuryFor } from "@/lib/treasury";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AMOUNT_PATTERN = /^\d+(\.\d+)?$/;
/** Intents one client may open per minute. A guest needs one or two. */
const PER_CLIENT = { windowMs: 60_000, max: 10 };
/** Open intents one wallet may have. The amount-tag space is 999 per wallet and asset (ADR 0008). */
const MAX_OPEN_PER_RECIPIENT = 100;

interface CreateIntentBody {
  venue: string;
  staff: string;
  chain: ChainId;
  symbol: string;
  amount: string;
  /** Whether the guest keeps the service fee on. Defaults to true. */
  fee: boolean;
}

function badRequest(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

function parseBody(body: unknown): CreateIntentBody | null {
  if (typeof body !== "object" || body === null) return null;
  const { venue, staff, chain, symbol, amount, fee } = body as Record<string, unknown>;
  if (
    typeof venue !== "string" ||
    typeof staff !== "string" ||
    typeof chain !== "string" ||
    typeof symbol !== "string" ||
    typeof amount !== "string"
  ) {
    return null;
  }
  if (!AMOUNT_PATTERN.test(amount)) return null;
  if (!listAdapters().some((a) => a.chain === chain)) return null;
  if (fee !== undefined && typeof fee !== "boolean") return null;
  return { venue, staff, chain: chain as ChainId, symbol, amount, fee: fee ?? true };
}

export async function POST(request: Request) {
  try {
    if (!allow(clientKey(request), PER_CLIENT)) {
      return NextResponse.json({ error: "too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
    }
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return badRequest("invalid json");
    }
    const body = parseBody(raw);
    if (!body) return badRequest("invalid body");

    const db = getDb();
    const target = await findStaffForGuest(db, body.venue, body.staff);
    if (!target) return badRequest("not found", 404);

    const wallet = target.wallets.find((w) => w.chain === body.chain);
    if (!wallet) return badRequest("no wallet for chain");

    const adapter = getAdapter(body.chain);
    const asset = payableAssets(adapter).find((a) => a.symbol === body.symbol);
    if (!asset) return badRequest("unknown asset");

    if ((await countOpenIntents(db, wallet.address)) >= MAX_OPEN_PER_RECIPIENT) {
      return NextResponse.json({ error: "too many open payments for this person, try again in a few minutes" }, { status: 429 });
    }

    let money;
    try {
      money = parseAmount(body.amount, asset);
    } catch (error) {
      if (error instanceof RangeError) return badRequest(error.message);
      throw error;
    }
    // Minimum tip is 0.1 of the asset unit.
    if (asset.decimals > 0 && money.minor < 10n ** BigInt(asset.decimals - 1)) {
      return badRequest("amount too small");
    }

    // Chains without a memo identify the intent by a tag in the last minor units.
    const tag = adapter.supportsMemo
      ? undefined
      : pickFreeTag(await listOpenTags(db, wallet.address, asset.symbol, asset.contract ?? null));
    const reference = adapter.createReference?.();
    // The fee needs a treasury on this chain and a wallet that signs several messages at once.
    const feeSupported = treasuryFor(body.chain) !== undefined && adapter.buildWalletTransaction !== undefined;
    const fee = feeSupported && body.fee ? computeServiceFee(money, defaultFeePolicy(asset.decimals)) : undefined;

    const intent = createIntent({
      venueId: target.venue.id,
      staffId: target.staff.id,
      recipient: wallet.address,
      money,
      ...(tag !== undefined ? { tag } : {}),
      ...(reference !== undefined ? { reference } : {}),
      ...(fee !== undefined ? { feeMinor: fee.minor } : {}),
    });
    const paymentRequest = adapter.buildPaymentRequest(intent);

    await insertIntent(db, {
      id: intent.id,
      venueId: intent.venueId,
      staffId: intent.staffId,
      chain: asset.chain,
      assetSymbol: asset.symbol,
      assetContract: asset.contract ?? null,
      decimals: asset.decimals,
      recipient: intent.recipient,
      amountMinor: money.minor,
      exactMinor: paymentRequest.exactMinor,
      reference: reference ?? null,
      tag: tag ?? null,
      feeMinor: fee?.minor ?? 0n,
      status: intent.status,
      createdAt: intent.createdAt,
      expiresAt: intent.expiresAt,
    });

    return NextResponse.json(
      {
        id: intent.id,
        uri: paymentRequest.uri,
        qrPayload: paymentRequest.qrPayload,
        memo: paymentRequest.memo,
        recipient: intent.recipient,
        chainName: adapter.displayName,
        exactMinor: paymentRequest.exactMinor.toString(),
        exactAmount: formatAmount({ asset, minor: paymentRequest.exactMinor }),
        amount: formatAmount(money),
        symbol: asset.symbol,
        feeAmount: fee ? formatAmount(fee) : null,
        walletConnect: adapter.buildWalletTransaction ? { kind: "ton-connect", network: chainNetwork(asset.chain) } : null,
        expiresAt: intent.expiresAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
