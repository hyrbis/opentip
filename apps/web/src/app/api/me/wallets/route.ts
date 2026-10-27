import { NextResponse } from "next/server";
import { getAdapter, type OwnershipProof } from "@opentip/chains";
import { upsertWallet } from "@opentip/db";
import { getDb } from "@/lib/db";
import { appOrigin } from "@/lib/origin";
import { acceptPayload } from "@/lib/proof-payload";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

const isString = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Checks the request body field by field. Returns null when any field has the wrong type. */
function parseBody(body: unknown): { chain: string; proof: OwnershipProof } | null {
  if (!isObject(body) || !isString(body.chain)) return null;
  const { address, publicKey, walletStateInit, proof } = body;
  if (!isString(address) || !isString(publicKey) || !isString(walletStateInit) || !isObject(proof)) return null;
  const { timestamp, domain, signature, payload } = proof;
  if (typeof timestamp !== "number" || !isString(signature) || !isString(payload) || !isObject(domain)) return null;
  const { lengthBytes, value } = domain;
  if (typeof lengthBytes !== "number" || !isString(value)) return null;
  return {
    chain: body.chain,
    proof: {
      address,
      publicKey,
      walletStateInit,
      proof: { timestamp, domain: { lengthBytes, value }, signature, payload },
    },
  };
}

/** Links a wallet to the signed-in staff member after the wallet proves ownership. */
export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || session.staffId === null) return bad("unauthorized", 401);

    const parsed = parseBody(await request.json().catch(() => null));
    if (!parsed) return bad("invalid body");
    // Only TON has a proof scheme in this phase (ADR 0009).
    if (parsed.chain !== "ton") return bad("unsupported chain");

    const adapter = getAdapter(parsed.chain);
    if (!adapter.verifyOwnershipProof) return bad("unsupported chain");

    const result = await adapter.verifyOwnershipProof(parsed.proof, {
      domain: new URL(appOrigin(request)).host,
      acceptPayload: (payload) => acceptPayload(payload),
    });
    if (!result.ok) return bad(result.reason);

    await upsertWallet(getDb(), {
      staffId: session.staffId,
      chain: parsed.chain,
      address: result.address,
      verifiedAt: new Date(),
    });
    return NextResponse.json({ address: result.address }, { headers: NO_STORE });
  } catch (error) {
    console.error(error);
    return bad("internal", 500);
  }
}
