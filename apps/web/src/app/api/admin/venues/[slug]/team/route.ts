import { NextResponse } from "next/server";
import { createTeam, findTeamForVenue } from "@opentip/db";
import { requireOwner } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** Enables the team pool of a venue. Returns the existing team row when there is one. */
export async function POST(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    if (!(await getSession())) return bad("unauthorized", 401);
    const { slug } = await params;
    const owned = await requireOwner(slug);
    if (!owned) return bad("not found", 404);

    const db = getDb();
    const existing = await findTeamForVenue(db, owned.venue.id);
    if (existing) {
      return NextResponse.json({ id: existing.id, slug: existing.slug, created: false }, { headers: NO_STORE });
    }
    const team = await createTeam(db, owned.venue.id);
    return NextResponse.json({ id: team.id, slug: team.slug, created: true }, { status: 201, headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
