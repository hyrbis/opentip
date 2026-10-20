import { describe, expect, it } from "vitest";
import { getAdapter } from "../registry";
import { createIntent } from "@opentip/core";
import { TRON_ASSETS, USDT_TRC20, tronAdapter } from "../adapters/tron/index";

// Well-known Tron mainnet address (Binance hot wallet).
const RECIPIENT = "TJRabPrwbZy45sbavfcjinPJC18kjpRTv8";
const USDT = TRON_ASSETS[0]!;

const intent = (tag: number | null = 417) =>
  createIntent({
    venueId: "v",
    staffId: "s",
    recipient: RECIPIENT,
    money: { asset: USDT, minor: 5_000_000n },
    id: "AbCdEfGhJkMn",
    ...(tag !== null ? { tag } : {}),
    now: new Date("2026-10-21T10:00:00Z"),
  });

const transfer = (overrides: Record<string, unknown> = {}) => ({
  transaction_id: "tx1",
  token_info: { address: USDT_TRC20 },
  from: "TSenderAddress",
  to: RECIPIENT,
  type: "Transfer",
  value: "5000417",
  block_timestamp: 1,
  ...overrides,
});

const fetchReturning = (body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;

describe("tron adapter", () => {
  it("is registered", () => {
    expect(getAdapter("tron")).toBe(tronAdapter);
  });

  it("validates and normalizes addresses", () => {
    expect(tronAdapter.validateAddress(RECIPIENT)).toBe(true);
    expect(tronAdapter.validateAddress(USDT_TRC20)).toBe(true);
    expect(tronAdapter.validateAddress("TJRabPrwbZy45sbavfcjinPJC18kjpRTv9")).toBe(false);
    expect(tronAdapter.validateAddress("not-an-address")).toBe(false);
    expect(tronAdapter.validateAddress("0xdAC17F958D2ee523a2206206994597C13D831ec7")).toBe(false);
    expect(tronAdapter.normalizeAddress(RECIPIENT)).toBe(RECIPIENT);
    expect(() => tronAdapter.normalizeAddress("not-an-address")).toThrow("Invalid Tron address");
  });

  it("builds a request with the tagged amount and bare address", () => {
    const req = tronAdapter.buildPaymentRequest(intent());
    expect(req.qrPayload).toBe(RECIPIENT);
    expect(req.exactMinor).toBe(5_000_417n);
    expect(req.uri).toBeUndefined();
    expect(req.memo).toBeUndefined();
  });

  it("throws without an amount tag", () => {
    expect(() => tronAdapter.buildPaymentRequest(intent(null))).toThrow(
      "Tron intent needs an amount tag",
    );
  });

  it("confirms a TRC-20 transfer with the exact tagged value", async () => {
    const i = intent();
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const recordingFetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ success: true, data: [transfer()] }));
    }) as unknown as typeof fetch;
    const check = await tronAdapter.verifyPayment(i, { fetch: recordingFetch, since: i.createdAt, apiKey: "k1" });
    expect(check).toEqual({
      status: "confirmed",
      txHash: "tx1",
      observedMinor: 5_000_417n,
      sender: "TSenderAddress",
    });
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0]!;
    expect(url).toMatch(/^https:\/\/api\.trongrid\.io\//);
    expect(url).toContain(RECIPIENT);
    expect(url).toContain("only_to=true");
    expect(url).toContain(`contract_address=${USDT_TRC20}`);
    expect(init?.headers).toEqual({ "TRON-PRO-API-KEY": "k1" });
  });

  it("stays pending when the value is untagged or the recipient differs", async () => {
    const i = intent();
    const fetch = fetchReturning({
      success: true,
      data: [
        transfer({ transaction_id: "tx2", value: "5000000" }),
        transfer({ transaction_id: "tx3", to: USDT_TRC20 }),
      ],
    });
    const check = await tronAdapter.verifyPayment(i, { fetch, since: i.createdAt });
    expect(check).toEqual({ status: "pending" });
  });

  it("reports an indexer error as failed", async () => {
    const i = intent();
    const failingFetch = (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch;
    const check = await tronAdapter.verifyPayment(i, { fetch: failingFetch, since: i.createdAt });
    expect(check).toEqual({ status: "failed", reason: "trongrid 500" });
  });
});
