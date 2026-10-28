import { NextResponse } from "next/server";
import { shortId, slugify } from "@opentip/core";
import { createStaff, staffSlugExists } from "@opentip/db";
import { requireOwner } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const NAME_MAX = 60;
const ROLE_MAX = 40;
const SLUG_TRIES = 50;
/** Slug of the team pool row. A person never gets it. */
const TEAM_SLUG = "team";

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Adds a staff member to a venue that the signed-in Telegram account owns. */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    if (!(await getSession())) return bad("unauthorized", 401);
    const { slug: venueSlug } = await params;
    const owned = await requireOwner(venueSlug);
    if (!owned) return bad("not found", 404);

    const body: unknown = await request.json().catch(() => null);
    if (!isObject(body) || typeof body.displayName !== "string") return bad("name required");
    if (body.role !== undefined && typeof body.role !== "string") return bad("invalid role");

    const displayName = body.displayName.trim();
    if (displayName.length < 1 || displayName.length > NAME_MAX) return bad("name required");
    const role = typeof body.role === "string" ? body.role.trim() : "";
    if (role.length > ROLE_MAX) return bad("role too long");

    const db = getDb();
    const venueId = owned.venue.id;
    const base = slugify(displayName) || shortId(8).toLowerCase();
    let slug: string | null = null;
    for (let n = 1; n <= SLUG_TRIES; n++) {
      const candidate = n === 1 ? base : `${base}-${n}`;
      // "team" belongs to the pool row (ADR 0011).
      if (candidate === TEAM_SLUG) continue;
      if (!(await staffSlugExists(db, venueId, candidate))) {
        slug = candidate;
        break;
      }
    }
    if (slug === null) return bad("slug taken", 409);

    const created = await createStaff(db, {
      venueId,
      slug,
      displayName,
      role: role || null,
      inviteCode: shortId(10),
    });
    return NextResponse.json(
      { id: created.id, slug: created.slug, inviteCode: created.inviteCode },
      { status: 201, headers: NO_STORE },
    );
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
