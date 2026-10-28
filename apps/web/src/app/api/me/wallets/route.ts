import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { verifyAndStoreWallet } from "@/lib/wallet-proof";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** Links a wallet to the signed-in staff member after the wallet proves ownership. */
export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.staffId === null) return bad("unauthorized", 401);

    const result = await verifyAndStoreWallet(request, session.staffId, await request.json().catch(() => null));
    if (!result.ok) return bad(result.error);
    return NextResponse.json({ address: result.address }, { headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
