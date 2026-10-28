import { NextResponse } from "next/server";
import { shortId } from "@opentip/core";
import { findStaffInVenue, updateStaff } from "@opentip/db";
import { requireOwner } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const NAME_MAX = 60;
const ROLE_MAX = 40;
const POOL_SHARE_MAX = 100;

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

interface Patch {
  active?: boolean;
  role?: string | null;
  displayName?: string;
  regenerateInvite?: true;
  poolShare?: number;
}

/** Checks the body field by field. Returns an error text for the first bad field. */
function parseBody(body: unknown): Patch | string {
  if (!isObject(body)) return "invalid body";
  const { active, regenerateInvite, role, displayName, poolShare } = body;
  if (active !== undefined && typeof active !== "boolean") return "invalid active";
  if (regenerateInvite !== undefined && regenerateInvite !== true) return "invalid regenerateInvite";
  if (role !== undefined && role !== null && typeof role !== "string") return "invalid role";
  if (displayName !== undefined && typeof displayName !== "string") return "invalid displayName";
  if (
    poolShare !== undefined &&
    (typeof poolShare !== "number" || !Number.isInteger(poolShare) || poolShare < 0 || poolShare > POOL_SHARE_MAX)
  ) {
    return "invalid poolShare";
  }

  const patch: Patch = {
    ...(active !== undefined ? { active } : {}),
    ...(regenerateInvite === true ? { regenerateInvite } : {}),
    ...(typeof poolShare === "number" ? { poolShare } : {}),
  };
  if (typeof role === "string") {
    const trimmed = role.trim();
    if (trimmed.length > ROLE_MAX) return "role too long";
    patch.role = trimmed || null;
  } else if (role === null) {
    patch.role = null;
  }
  if (typeof displayName === "string") {
    const trimmed = displayName.trim();
    if (trimmed.length < 1 || trimmed.length > NAME_MAX) return "name required";
    patch.displayName = trimmed;
  }
  return patch;
}

/** Changes one staff member of a venue that the signed-in Telegram account owns. */
export async function PATCH(request: Request, { params }: { params: Promise<{ slug: string; staffId: string }> }) {
  try {
    if (!(await getSession())) return bad("unauthorized", 401);
    const { slug, staffId } = await params;
    const owned = await requireOwner(slug);
    if (!owned) return bad("not found", 404);

    const parsed = parseBody(await request.json().catch(() => null));
    if (typeof parsed === "string") return bad(parsed);

    const db = getDb();
    const person = await findStaffInVenue(db, owned.venue.id, staffId);
    if (!person) return bad("not found", 404);
    // Only people carry a pool weight. The team row is the pool itself.
    if (parsed.poolShare !== undefined && person.kind !== "person") return bad("not a person");

    const inviteCode = parsed.regenerateInvite ? shortId(10) : undefined;
    await updateStaff(db, person.id, {
      ...(parsed.active !== undefined ? { active: parsed.active } : {}),
      ...(parsed.role !== undefined ? { role: parsed.role } : {}),
      ...(parsed.displayName !== undefined ? { displayName: parsed.displayName } : {}),
      ...(inviteCode !== undefined ? { inviteCode } : {}),
      ...(parsed.poolShare !== undefined ? { poolShare: parsed.poolShare } : {}),
    });
    return NextResponse.json(
      { ok: true, ...(inviteCode !== undefined ? { inviteCode } : {}) },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
