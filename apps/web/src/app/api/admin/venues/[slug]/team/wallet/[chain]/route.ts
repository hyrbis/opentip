import { NextResponse } from "next/server";
import { listAdapters } from "@opentip/chains";
import { deleteWallet, findTeamForVenue } from "@opentip/db";
import { requireOwner } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** Unlinks the pool wallet of the team row on one chain. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ slug: string; chain: string }> }) {
  try {
    if (!(await getSession())) return bad("unauthorized", 401);
    const { slug, chain } = await params;
    const owned = await requireOwner(slug);
    if (!owned) return bad("not found", 404);

    const adapter = listAdapters().find((a) => a.chain === chain);
    if (!adapter) return bad("unsupported chain");

    const db = getDb();
    const team = await findTeamForVenue(db, owned.venue.id);
    if (!team) return bad("no team", 404);

    await deleteWallet(db, team.id, adapter.chain);
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
