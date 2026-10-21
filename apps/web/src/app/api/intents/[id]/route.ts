import { NextResponse } from "next/server";
import { INTENT_ID_PATTERN, isExpired } from "@opentip/core";
import { findIntent, toPaymentIntent } from "@opentip/db";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Status of one intent, read from the database only. The worker (ADR 0008) watches the
 * chain and writes confirmations; this route never calls an indexer.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!INTENT_ID_PATTERN.test(id)) {
      return NextResponse.json({ error: "invalid id" }, { status: 400, headers: NO_STORE });
    }
    const row = await findIntent(getDb(), id);
    if (!row) {
      return NextResponse.json({ error: "not found" }, { status: 404, headers: NO_STORE });
    }
    // Report expiry as soon as the deadline passes. The worker writes the status a moment later.
    const status = isExpired(toPaymentIntent(row)) ? "expired" : row.status;
    return NextResponse.json({ status }, { headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "internal" }, { status: 500, headers: NO_STORE });
  }
}
