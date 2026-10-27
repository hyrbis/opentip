import { describe, expect, it } from "vitest";
import { Address, beginCell, storeStateInit, type StateInit } from "@ton/core";
import { keyPairFromSeed, sha256, sign } from "@ton/crypto";
import { WalletContractV4, WalletContractV5R1 } from "@ton/ton";
import type { OwnershipProof, ProofContext } from "../adapter";
import { tonAdapter } from "../adapters/ton/index";

const DOMAIN = "opentip.app";
const PAYLOAD = "1792540800.0123456789abcdef";
const NOW = new Date("2026-10-21T10:00:00Z");
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

const keys = keyPairFromSeed(Buffer.alloc(32, 7));
const otherKeys = keyPairFromSeed(Buffer.alloc(32, 9));

const ctx: ProofContext = { domain: DOMAIN, acceptPayload: (p) => p === PAYLOAD, now: NOW };

/** Builds the signed bytes as the TON Connect spec describes, independent of the adapter code. */
async function digest(address: Address, domain: string, timestamp: number, payload: string): Promise<Buffer> {
  const wc = Buffer.alloc(4);
  wc.writeInt32BE(address.workChain);
  const len = Buffer.alloc(4);
  len.writeUInt32LE(Buffer.byteLength(domain));
  const ts = Buffer.alloc(8);
  ts.writeBigUInt64LE(BigInt(timestamp));
  const message = Buffer.concat([
    Buffer.from("ton-proof-item-v2/"),
    wc,
    address.hash,
    len,
    Buffer.from(domain),
    ts,
    Buffer.from(payload),
  ]);
  return sha256(Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from("ton-connect"), await sha256(message)]));
}

function stateInitBoc(init: StateInit): string {
  return beginCell().store(storeStateInit(init)).endCell().toBoc().toString("base64");
}

async function makeProof(
  wallet: { address: Address; init: StateInit },
  opts: { domain?: string; timestamp?: number; payload?: string; secretKey?: Buffer } = {},
): Promise<OwnershipProof> {
  const domain = opts.domain ?? DOMAIN;
  const timestamp = opts.timestamp ?? NOW_SECONDS - 30;
  const payload = opts.payload ?? PAYLOAD;
  const toSign = await digest(wallet.address, domain, timestamp, payload);
  return {
    address: wallet.address.toRawString(),
    publicKey: keys.publicKey.toString("hex"),
    walletStateInit: stateInitBoc(wallet.init),
    proof: {
      timestamp,
      domain: { lengthBytes: Buffer.byteLength(domain), value: domain },
      signature: sign(toSign, opts.secretKey ?? keys.secretKey).toString("base64"),
      payload,
    },
  };
}

const v4 = WalletContractV4.create({ workchain: 0, publicKey: keys.publicKey });
const v5 = WalletContractV5R1.create({ workchain: 0, publicKey: keys.publicKey });
const verify = (input: OwnershipProof, context: ProofContext = ctx) => tonAdapter.verifyOwnershipProof!(input, context);

describe("ton ownership proof", () => {
  it("accepts a valid proof from a v4 wallet and returns the normalized address", async () => {
    const result = await verify(await makeProof(v4));
    expect(result).toEqual({ ok: true, address: tonAdapter.normalizeAddress(v4.address.toRawString()) });
    expect(result.ok && result.address).toMatch(/^UQ/);
  });

  it("accepts a valid proof from a v5r1 wallet", async () => {
    const result = await verify(await makeProof(v5));
    expect(result).toEqual({ ok: true, address: tonAdapter.normalizeAddress(v5.address.toRawString()) });
  });

  it("rejects a proof signed for another domain", async () => {
    const proof = await makeProof(v4, { domain: "evil.example" });
    expect(await verify(proof)).toEqual({ ok: false, reason: "domain mismatch" });
  });

  it("rejects a proof with a wrong domain length", async () => {
    const proof = await makeProof(v4);
    const bad = { ...proof, proof: { ...proof.proof, domain: { lengthBytes: 3, value: DOMAIN } } };
    expect(await verify(bad)).toEqual({ ok: false, reason: "domain mismatch" });
  });

  it("rejects an old proof", async () => {
    const proof = await makeProof(v4, { timestamp: NOW_SECONDS - 16 * 60 });
    expect(await verify(proof)).toEqual({ ok: false, reason: "proof expired" });
  });

  it("rejects a payload we did not issue", async () => {
    const proof = await makeProof(v4, { payload: "forged" });
    expect(await verify(proof)).toEqual({ ok: false, reason: "unknown payload" });
  });

  it("rejects an address that the state init does not deploy to", async () => {
    const proof = await makeProof(v4);
    expect(await verify({ ...proof, address: v5.address.toRawString() })).toEqual({
      ok: false,
      reason: "address does not match state init",
    });
  });

  it("rejects a public key that is not in the state init", async () => {
    const proof = await makeProof(v4, { secretKey: otherKeys.secretKey });
    expect(await verify({ ...proof, publicKey: otherKeys.publicKey.toString("hex") })).toEqual({
      ok: false,
      reason: "public key does not match state init",
    });
  });

  it("rejects a tampered signature", async () => {
    const proof = await makeProof(v4);
    const signature = Buffer.from(proof.proof.signature, "base64");
    signature[0] = signature[0]! ^ 0xff;
    const bad = { ...proof, proof: { ...proof.proof, signature: signature.toString("base64") } };
    expect(await verify(bad)).toEqual({ ok: false, reason: "bad signature" });
  });

  it("rejects a signature by another key", async () => {
    const proof = await makeProof(v4, { secretKey: otherKeys.secretKey });
    expect(await verify(proof)).toEqual({ ok: false, reason: "bad signature" });
  });

  it("reports a malformed state init", async () => {
    const proof = await makeProof(v4);
    expect(await verify({ ...proof, walletStateInit: "not-a-boc" })).toEqual({ ok: false, reason: "malformed proof" });
  });
});
