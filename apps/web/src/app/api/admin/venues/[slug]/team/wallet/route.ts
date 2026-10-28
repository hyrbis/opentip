import { NextResponse } from "next/server";
import { findTeamForVenue } from "@opentip/db";
import { requireOwner } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/session";
import { verifyAndStoreWallet } from "@/lib/wallet-proof";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** Links the venue's pool wallet to the team row after the wallet proves ownership. */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    if (!(await getSession())) return bad("unauthorized", 401);
    const { slug } = await params;
    const owned = await requireOwner(slug);
    if (!owned) return bad("not found", 404);

    const team = await findTeamForVenue(getDb(), owned.venue.id);
    if (!team) return bad("no team", 404);

    const result = await verifyAndStoreWallet(request, team.id, await request.json().catch(() => null));
    if (!result.ok) return bad(result.error);
    return NextResponse.json({ address: result.address }, { headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
