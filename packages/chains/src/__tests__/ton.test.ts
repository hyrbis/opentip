import { describe, expect, it } from "vitest";
import { createIntent } from "@opentip/core";
import { TON_ASSETS, tonAdapter } from "../adapters/ton/index";
import { getAdapter } from "../registry";

// Well-known TON address (TON Foundation) in bounceable form.
const RECIPIENT = "EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N";
const USDT = TON_ASSETS[0]!;
const TON = TON_ASSETS[1]!;

const intent = (asset = USDT) =>
  createIntent({
    venueId: "v",
    staffId: "s",
    recipient: RECIPIENT,
    money: { asset, minor: asset === USDT ? 2_500_000n : 1_000_000_000n },
    id: "AbCdEfGhJkMn",
    now: new Date("2026-10-21T10:00:00Z"),
  });

const fetchReturning = (body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;

describe("ton adapter", () => {
  it("is registered", () => {
    expect(getAdapter("ton")).toBe(tonAdapter);
  });

  it("validates and normalizes addresses", () => {
    expect(tonAdapter.validateAddress(RECIPIENT)).toBe(true);
    expect(tonAdapter.validateAddress("not-an-address")).toBe(false);
    // bounceable EQ... becomes non-bounceable UQ... after normalization
    expect(tonAdapter.normalizeAddress(RECIPIENT)).toMatch(/^UQ/);
  });

  it("builds a jetton transfer link with memo", () => {
    const req = tonAdapter.buildPaymentRequest(intent(USDT));
    expect(req.memo).toBe("otp:AbCdEfGhJkMn");
    expect(req.exactMinor).toBe(2_500_000n);
    expect(req.uri).toMatch(/^ton:\/\/transfer\/UQ/);
    expect(req.uri).toContain("amount=2500000");
    expect(req.uri).toContain(`jetton=${USDT.contract}`);
    expect(req.uri).toContain("text=otp%3AAbCdEfGhJkMn");
  });

  it("builds a native transfer link without jetton param", () => {
    const req = tonAdapter.buildPaymentRequest(intent(TON));
    expect(req.uri).not.toContain("jetton=");
    expect(req.uri).toContain("amount=1000000000");
  });

  it("confirms a jetton transfer that matches memo, jetton and amount", async () => {
    const i = intent(USDT);
    const fetch = fetchReturning({
      events: [
        {
          event_id: "evt1",
          timestamp: 1,
          in_progress: false,
          actions: [
            {
              type: "JettonTransfer",
              status: "ok",
              JettonTransfer: {
                amount: "2500000",
                comment: "otp:AbCdEfGhJkMn",
                sender: { address: "0:aa" },
                jetton: { address: USDT.contract },
              },
            },
          ],
        },
      ],
    });
    const check = await tonAdapter.verifyPayment(i, { fetch, since: i.createdAt });
    expect(check).toEqual({ status: "confirmed", txHash: "evt1", observedMinor: 2_500_000n, sender: "0:aa" });
  });

  it("stays pending when the memo differs or the amount is short", async () => {
    const i = intent(USDT);
    const fetch = fetchReturning({
      events: [
        {
          event_id: "evt2",
          timestamp: 1,
          in_progress: false,
          actions: [
            {
              type: "JettonTransfer",
              status: "ok",
              JettonTransfer: { amount: "2500000", comment: "otp:zzzzzzzzzzzz", jetton: { address: USDT.contract } },
            },
            {
              type: "JettonTransfer",
              status: "ok",
              JettonTransfer: { amount: "100", comment: "otp:AbCdEfGhJkMn", jetton: { address: USDT.contract } },
            },
          ],
        },
      ],
    });
    const check = await tonAdapter.verifyPayment(i, { fetch, since: i.createdAt });
    expect(check).toEqual({ status: "pending" });
  });

  it("reports an indexer error as failed", async () => {
    const i = intent(USDT);
    const failingFetch = (async () => new Response("nope", { status: 503 })) as unknown as typeof fetch;
    const check = await tonAdapter.verifyPayment(i, { fetch: failingFetch, since: i.createdAt });
    expect(check).toEqual({ status: "failed", reason: "tonapi 503" });
  });
});
