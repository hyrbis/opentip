import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/admin";
import { issuePayload } from "@/lib/proof-payload";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** Issues a fresh `ton_proof` payload for the owner who links the pool wallet. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    if (!(await getSession())) return bad("unauthorized", 401);
    const { slug } = await params;
    if (!(await requireOwner(slug))) return bad("not found", 404);
    return NextResponse.json({ payload: issuePayload() }, { headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
