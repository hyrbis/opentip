import { NextResponse } from "next/server";
import { INTENT_ID_PATTERN } from "@opentip/core";
import { findIntent } from "@opentip/db";
import { getDb } from "@/lib/db";
import { verifyIntent } from "@/lib/verify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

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
    const result = await verifyIntent(row);
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "internal" }, { status: 500, headers: NO_STORE });
  }
}
