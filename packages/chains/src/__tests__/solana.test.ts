import bs58 from "bs58";
import { describe, expect, it } from "vitest";
import { getAdapter } from "../registry";
import { createIntent } from "@opentip/core";
import { SOLANA_ASSETS, USDC_MINT, createReference, solanaAdapter } from "../adapters/solana/index";

const RECIPIENT = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SENDER = "Sender1111111111111111111111111111111111111";
const USDC = SOLANA_ASSETS[0]!;
const SOL = SOLANA_ASSETS[1]!;
const REFERENCE = createReference((out) => out.fill(7));

const intent = (asset = USDC, reference: string | null = REFERENCE) =>
  createIntent({
    venueId: "v",
    staffId: "s",
    recipient: RECIPIENT,
    money: { asset, minor: asset === USDC ? 5_000_000n : 500_000_000n },
    id: "AbCdEfGhJkMn",
    ...(reference !== null ? { reference } : {}),
    now: new Date("2026-10-21T10:00:00Z"),
  });

interface RpcCall {
  url: string;
  method: string;
  params: unknown[];
}

/** Mock fetch that answers JSON-RPC calls by method name and records each call. */
const rpcFetch = (results: Record<string, unknown>) => {
  const calls: RpcCall[] = [];
  const mock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
    calls.push({ url: String(input), method: body.method, params: body.params });
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: results[body.method] ?? null }));
  }) as unknown as typeof fetch;
  return { fetch: mock, calls };
};

const usdcTx = (pre: string, post: string, err: unknown = null) => ({
  transaction: { message: { accountKeys: [SENDER, "SenderAta", "RecipientAta", RECIPIENT, USDC_MINT] } },
  meta: {
    err,
    preBalances: [1_000_000, 0, 0, 0, 0],
    postBalances: [995_000, 0, 0, 0, 0],
    preTokenBalances: [
      { accountIndex: 1, mint: USDC_MINT, owner: SENDER, uiTokenAmount: { amount: "9000000" } },
      { accountIndex: 2, mint: USDC_MINT, owner: RECIPIENT, uiTokenAmount: { amount: pre } },
    ],
    postTokenBalances: [
      { accountIndex: 1, mint: USDC_MINT, owner: SENDER, uiTokenAmount: { amount: "4000000" } },
      { accountIndex: 2, mint: USDC_MINT, owner: RECIPIENT, uiTokenAmount: { amount: post } },
    ],
  },
});

const solTx = (received: number) => ({
  transaction: { message: { accountKeys: [SENDER, RECIPIENT, "11111111111111111111111111111111"] } },
  meta: {
    err: null,
    preBalances: [2_000_000_000, 100_000_000, 1],
    postBalances: [2_000_000_000 - received - 5_000, 100_000_000 + received, 1],
  },
});

const okSignature = [{ signature: "sig1", err: null, blockTime: 1 }];

describe("solana adapter", () => {
  it("is registered", () => {
    expect(getAdapter("solana")).toBe(solanaAdapter);
  });

  it("creates a 32-byte base58 reference", () => {
    expect(bs58.decode(REFERENCE)).toHaveLength(32);
    const a = createReference();
    const b = createReference();
    expect(bs58.decode(a)).toHaveLength(32);
    expect(a).not.toBe(b);
  });

  it("validates and normalizes addresses", () => {
    expect(solanaAdapter.validateAddress(RECIPIENT)).toBe(true);
    expect(solanaAdapter.validateAddress(USDC_MINT)).toBe(true);
    expect(solanaAdapter.validateAddress("not-an-address")).toBe(false);
    expect(solanaAdapter.validateAddress(bs58.encode(new Uint8Array(31).fill(1)))).toBe(false);
    expect(solanaAdapter.validateAddress("0x52908400098527886E0F7030069857D2E4169EE7")).toBe(false);
    expect(solanaAdapter.normalizeAddress(RECIPIENT)).toBe(RECIPIENT);
    expect(() => solanaAdapter.normalizeAddress("not-an-address")).toThrow("Invalid Solana address");
  });

  it("builds a USDC transfer request with reference", () => {
    const req = solanaAdapter.buildPaymentRequest(intent(USDC));
    expect(req.uri?.startsWith(`solana:${RECIPIENT}?`)).toBe(true);
    expect(req.uri).toContain("amount=5");
    expect(req.uri).toContain(`spl-token=${USDC_MINT}`);
    expect(req.uri).toContain(`reference=${REFERENCE}`);
    expect(req.uri).toContain("label=OpenTip");
    expect(req.uri).toContain("message=Tip+AbCdEfGhJkMn");
    expect(req.qrPayload).toBe(req.uri);
    expect(req.memo).toBe(REFERENCE);
    expect(req.exactMinor).toBe(5_000_000n);
  });

  it("builds a SOL transfer request without spl-token", () => {
    const req = solanaAdapter.buildPaymentRequest(intent(SOL));
    expect(req.uri).toContain("amount=0.5");
    expect(req.uri).not.toContain("spl-token=");
  });

  it("throws without a reference", () => {
    expect(() => solanaAdapter.buildPaymentRequest(intent(USDC, null))).toThrow(
      "Solana intent needs a reference",
    );
  });

  it("confirms a USDC transfer to the recipient", async () => {
    const i = intent(USDC);
    const { fetch, calls } = rpcFetch({
      getSignaturesForAddress: okSignature,
      getTransaction: usdcTx("1000000", "6000000"),
    });
    const check = await solanaAdapter.verifyPayment(i, { fetch, since: i.createdAt });
    expect(check).toEqual({ status: "confirmed", txHash: "sig1", observedMinor: 5_000_000n, sender: SENDER });
    expect(calls[0]).toMatchObject({
      url: "https://api.mainnet-beta.solana.com",
      method: "getSignaturesForAddress",
      params: [REFERENCE, { limit: 10, commitment: "confirmed" }],
    });
    expect(calls[1]).toMatchObject({ method: "getTransaction", params: ["sig1", expect.anything()] });
  });

  it("confirms a SOL transfer through lamport balances", async () => {
    const i = intent(SOL);
    const { fetch } = rpcFetch({ getSignaturesForAddress: okSignature, getTransaction: solTx(500_000_000) });
    const check = await solanaAdapter.verifyPayment(i, { fetch, since: i.createdAt });
    expect(check).toEqual({ status: "confirmed", txHash: "sig1", observedMinor: 500_000_000n, sender: SENDER });
  });

  it("stays pending without signatures, on a failed transaction or a short amount", async () => {
    const i = intent(USDC);
    const failedTx = usdcTx("0", "5000000", { InstructionError: [0, "Custom"] });
    const cases = [
      rpcFetch({ getSignaturesForAddress: [] }),
      rpcFetch({ getSignaturesForAddress: okSignature, getTransaction: failedTx }),
      rpcFetch({ getSignaturesForAddress: okSignature, getTransaction: usdcTx("0", "4999999") }),
      rpcFetch({ getSignaturesForAddress: okSignature, getTransaction: null }),
    ];
    for (const { fetch } of cases) {
      expect(await solanaAdapter.verifyPayment(i, { fetch, since: i.createdAt })).toEqual({ status: "pending" });
    }
    const sol = intent(SOL);
    const { fetch } = rpcFetch({ getSignaturesForAddress: okSignature, getTransaction: solTx(499_999_999) });
    expect(await solanaAdapter.verifyPayment(sol, { fetch, since: sol.createdAt })).toEqual({ status: "pending" });
  });

  it("reports RPC errors as failed", async () => {
    const i = intent(USDC);
    const httpFail = (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch;
    expect(await solanaAdapter.verifyPayment(i, { fetch: httpFail, since: i.createdAt })).toEqual({
      status: "failed",
      reason: "solana rpc 500",
    });
    const rpcFail = (async () =>
      new Response(
        JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Invalid param" } }),
      )) as unknown as typeof fetch;
    expect(await solanaAdapter.verifyPayment(i, { fetch: rpcFail, since: i.createdAt })).toEqual({
      status: "failed",
      reason: "solana rpc error: Invalid param",
    });
    const noRef = intent(USDC, null);
    expect(await solanaAdapter.verifyPayment(noRef, { fetch: httpFail, since: noRef.createdAt })).toEqual({
      status: "failed",
      reason: "intent has no reference",
    });
  });

  it("uses ctx.rpcUrl, or devnet on testnet", async () => {
    const i = intent(USDC);
    const custom = rpcFetch({ getSignaturesForAddress: [] });
    await solanaAdapter.verifyPayment(i, { fetch: custom.fetch, since: i.createdAt, rpcUrl: "https://rpc.example" });
    expect(custom.calls[0]?.url).toBe("https://rpc.example");
    const devnet = rpcFetch({ getSignaturesForAddress: [] });
    await solanaAdapter.verifyPayment(i, { fetch: devnet.fetch, since: i.createdAt, network: "testnet" });
    expect(devnet.calls[0]?.url).toBe("https://api.devnet.solana.com");
  });
});
