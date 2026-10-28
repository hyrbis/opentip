import { NextResponse } from "next/server";
import { INTENT_ID_PATTERN, parseReview, shortId } from "@opentip/core";
import { findIntent, insertReviewIfAbsent } from "@opentip/db";
import { getDb } from "@/lib/db";
import { allow, clientKey } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
/** Reviews one client may send per minute. A guest sends one. */
const PER_CLIENT = { windowMs: 60_000, max: 5 };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** Stores the guest review of a confirmed tip. One review per intent. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!allow(`review:${clientKey(request)}`, PER_CLIENT)) {
      return NextResponse.json(
        { error: "too many requests" },
        { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } },
      );
    }

    const { id } = await params;
    if (!INTENT_ID_PATTERN.test(id)) return bad("invalid id");

    const db = getDb();
    const row = await findIntent(db, id);
    if (!row) return bad("not found", 404);
    if (row.status !== "confirmed") return bad("tip not confirmed", 409);

    const body: unknown = await request.json().catch(() => null);
    const review = parseReview(body);
    if (!review.ok) return bad(review.error === "rating" ? "rating must be 1 to 5" : "text too long");

    const inserted = await insertReviewIfAbsent(db, {
      id: shortId(),
      intentId: row.id,
      venueId: row.venueId,
      staffId: row.staffId,
      rating: review.rating,
      text: review.text,
    });
    if (!inserted) return bad("already reviewed", 409);

    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
