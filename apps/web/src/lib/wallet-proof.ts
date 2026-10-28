import { getAdapter, type OwnershipProof } from "@opentip/chains";
import { upsertWallet } from "@opentip/db";
import { getDb } from "./db";
import { appOrigin } from "./origin";
import { acceptPayload } from "./proof-payload";

const isString = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Checks a wallet proof body field by field. Returns null when any field has the wrong type. */
export function parseWalletProofBody(body: unknown): { chain: string; proof: OwnershipProof } | null {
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

/** Checks the wallet proof and stores the proven address for one staff row. */
export async function verifyAndStoreWallet(
  request: Request,
  staffId: string,
  body: unknown,
): Promise<{ ok: true; address: string } | { ok: false; error: string }> {
  const parsed = parseWalletProofBody(body);
  if (!parsed) return { ok: false, error: "invalid body" };
  // Only TON has a proof scheme in this phase (ADR 0009).
  if (parsed.chain !== "ton") return { ok: false, error: "unsupported chain" };

  const adapter = getAdapter(parsed.chain);
  if (!adapter.verifyOwnershipProof) return { ok: false, error: "unsupported chain" };

  const result = await adapter.verifyOwnershipProof(parsed.proof, {
    domain: new URL(appOrigin(request)).host,
    acceptPayload: (payload) => acceptPayload(payload),
  });
  if (!result.ok) return { ok: false, error: result.reason };

  await upsertWallet(getDb(), { staffId, chain: parsed.chain, address: result.address, verifiedAt: new Date() });
  return { ok: true, address: result.address };
}
