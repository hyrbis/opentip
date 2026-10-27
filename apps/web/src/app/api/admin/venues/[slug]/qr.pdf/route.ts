import { NextResponse } from "next/server";
import { listStaffForVenue } from "@opentip/db";
import { requireOwner } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { appOrigin } from "@/lib/origin";
import { buildQrCardsPdf } from "@/lib/qr-cards";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** Printable A4 sheet with one QR card per active staff member. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    if (!(await getSession())) return bad("unauthorized", 401);
    const { slug } = await params;
    const owned = await requireOwner(slug);
    if (!owned) return bad("not found", 404);

    const { venue } = owned;
    const origin = appOrigin(request);
    const people = await listStaffForVenue(getDb(), venue.id);
    const cards = people
      .filter((p) => p.staff.active)
      .map((p) => ({
        venueName: venue.name,
        staffName: p.staff.displayName,
        role: p.staff.role,
        url: `${origin}/t/${venue.slug}/${p.staff.slug}`,
      }));
    if (cards.length === 0) return bad("no active staff");

    const bytes = await buildQrCardsPdf(cards);
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${venue.slug}-qr-cards.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
