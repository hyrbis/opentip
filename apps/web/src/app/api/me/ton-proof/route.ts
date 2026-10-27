import { NextResponse } from "next/server";
import { issuePayload } from "@/lib/proof-payload";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** Issues a fresh payload for the TON Connect `ton_proof` request. */
export async function GET() {
  try {
    const session = await getSession();
    if (!session || session.staffId === null) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
    }
    return NextResponse.json({ payload: issuePayload() }, { headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "internal" }, { status: 500, headers: NO_STORE });
  }
}
