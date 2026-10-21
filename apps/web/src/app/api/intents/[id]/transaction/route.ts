import { NextResponse } from "next/server";
import { getAdapter } from "@opentip/chains";
import { INTENT_ID_PATTERN } from "@opentip/core";
import { findIntent } from "@opentip/db";
import { getDb } from "@/lib/db";
import { buildContext } from "@/lib/treasury";
import { toPaymentIntent } from "@/lib/verify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/**
 * Builds the unsigned tip + fee transaction for a connected wallet (ADR 0007).
 * The guest's wallet signs it. The server never holds a key.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!INTENT_ID_PATTERN.test(id)) return bad("invalid id");

    const body = (await request.json().catch(() => null)) as { sender?: unknown } | null;
    const sender = typeof body?.sender === "string" ? body.sender : null;
    if (!sender) return bad("sender required");

    const row = await findIntent(getDb(), id);
    if (!row) return bad("not found", 404);
    if (row.status !== "pending") return bad("intent is not pending", 409);

    const adapter = getAdapter(row.chain);
    if (!adapter.buildWalletTransaction) return bad("chain has no wallet transaction", 400);
    if (!adapter.validateAddress(sender)) return bad("invalid sender");

    const tx = await adapter.buildWalletTransaction(toPaymentIntent(row), buildContext(row.chain, sender));
    return NextResponse.json(tx, { headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
