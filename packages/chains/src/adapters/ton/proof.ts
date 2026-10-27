import { Address, Cell, contractAddress, loadStateInit, type StateInit } from "@ton/core";
import { sha256, signVerify } from "@ton/crypto";
import type { OwnershipCheck, OwnershipProof, ProofContext } from "../../adapter";

/** How far the proof timestamp may drift from the server clock. */
const PROOF_TTL_SECONDS = 15 * 60;
const PROOF_PREFIX = "ton-proof-item-v2/";
const CONNECT_PREFIX = "ton-connect";

function fail(reason: string): OwnershipCheck {
  return { ok: false, reason };
}

/**
 * Builds the bytes the wallet signs (TON Connect `ton_proof`):
 * sha256(0xffff ++ "ton-connect" ++ sha256("ton-proof-item-v2/" ++ address ++ domain ++ timestamp ++ payload)).
 */
async function proofDigest(address: Address, proof: OwnershipProof["proof"]): Promise<Buffer> {
  const workchain = Buffer.alloc(4);
  workchain.writeInt32BE(address.workChain);
  const domainLength = Buffer.alloc(4);
  domainLength.writeUInt32LE(proof.domain.lengthBytes);
  const timestamp = Buffer.alloc(8);
  timestamp.writeBigUInt64LE(BigInt(proof.timestamp));

  const message = Buffer.concat([
    Buffer.from(PROOF_PREFIX, "utf8"),
    workchain,
    address.hash,
    domainLength,
    Buffer.from(proof.domain.value, "utf8"),
    timestamp,
    Buffer.from(proof.payload, "utf8"),
  ]);
  const inner = await sha256(message);
  return sha256(Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from(CONNECT_PREFIX, "utf8"), inner]));
}

/**
 * Reads the public key from wallet data. Accepts wallet v3/v4
 * (seqno, subwallet id, key) and wallet v5r1 (signature flag, seqno, wallet id, key).
 */
function publicKeysOf(stateInit: StateInit): Buffer[] {
  const data = stateInit.data;
  if (!data) return [];
  const keys: Buffer[] = [];
  const v4 = data.beginParse();
  if (v4.remainingBits >= 64 + 256) {
    v4.skip(64);
    keys.push(v4.loadBuffer(32));
  }
  const v5 = data.beginParse();
  if (v5.remainingBits >= 65 + 256) {
    v5.skip(65);
    keys.push(v5.loadBuffer(32));
  }
  return keys;
}

/** Verifies a TON Connect `ton_proof` on the server. Returns the normalized address on success. */
export async function verifyTonProof(input: OwnershipProof, ctx: ProofContext): Promise<OwnershipCheck> {
  const { proof } = input;

  // 1. The wallet signed for our domain.
  if (
    proof.domain.value !== ctx.domain ||
    proof.domain.lengthBytes !== Buffer.byteLength(proof.domain.value, "utf8")
  ) {
    return fail("domain mismatch");
  }

  // 2. The proof is fresh.
  const nowSeconds = Math.floor((ctx.now ?? new Date()).getTime() / 1000);
  if (!Number.isFinite(proof.timestamp) || Math.abs(nowSeconds - proof.timestamp) > PROOF_TTL_SECONDS) {
    return fail("proof expired");
  }

  // 3. We issued the payload.
  if (!ctx.acceptPayload(proof.payload)) return fail("unknown payload");

  try {
    // 4. The state init deploys to the claimed address.
    const address = Address.parse(input.address);
    const stateInit = loadStateInit(Cell.fromBase64(input.walletStateInit).beginParse());
    const derived = contractAddress(address.workChain, stateInit);
    if (derived.toRawString() !== address.toRawString()) return fail("address does not match state init");

    // 5. The public key belongs to that wallet.
    const publicKey = Buffer.from(input.publicKey, "hex");
    if (publicKey.length !== 32 || !publicKeysOf(stateInit).some((key) => key.equals(publicKey))) {
      return fail("public key does not match state init");
    }

    // 6. The key signed the proof.
    const digest = await proofDigest(address, proof);
    const signature = Buffer.from(proof.signature, "base64");
    if (signature.length !== 64 || !signVerify(digest, signature, publicKey)) return fail("bad signature");

    return { ok: true, address: address.toString({ bounceable: false, urlSafe: true }) };
  } catch {
    return fail("malformed proof");
  }
}
