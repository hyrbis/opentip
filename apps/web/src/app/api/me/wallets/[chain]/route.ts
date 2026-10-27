import { NextResponse } from "next/server";
import { listAdapters } from "@opentip/chains";
import { deleteWallet } from "@opentip/db";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** Unlinks the wallet of the signed-in staff member on one chain. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ chain: string }> }) {
  try {
    const session = await getSession();
    if (!session || session.staffId === null) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
    }

    const { chain } = await params;
    const adapter = listAdapters().find((a) => a.chain === chain);
    if (!adapter) return NextResponse.json({ error: "unsupported chain" }, { status: 400, headers: NO_STORE });

    await deleteWallet(getDb(), session.staffId, adapter.chain);
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "internal" }, { status: 500, headers: NO_STORE });
  }
}
