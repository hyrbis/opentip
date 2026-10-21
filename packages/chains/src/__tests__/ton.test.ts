import { describe, expect, it } from "vitest";
import { Address, Cell } from "@ton/core";
import { createIntent } from "@opentip/core";
import { TON_ASSETS, tonAdapter } from "../adapters/ton/index";
import { getAdapter } from "../registry";

// Well-known TON address (TON Foundation) in bounceable form.
const RECIPIENT = "EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N";
const USDT = TON_ASSETS[0]!;
const TON = TON_ASSETS[1]!;

const SENDER = "UQAo1yFlMct9WJUfTYcDtEiYZzebX6AZBa1utQHBYAXAeLHy";
const TREASURY = "UQAnk4d87MytRRSjo8bJhJM5oQP8jBR0Z2b_Q39uq_3nXJFp";
const NOW = new Date("2026-10-21T10:00:00Z");

const intent = (asset = USDT, feeMinor?: bigint) =>
  createIntent({
    venueId: "v",
    staffId: "s",
    recipient: RECIPIENT,
    money: { asset, minor: asset === USDT ? 2_500_000n : 1_000_000_000n },
    id: "AbCdEfGhJkMn",
    now: NOW,
    ...(feeMinor !== undefined ? { feeMinor } : {}),
  });

const bodyOf = (payload: string | undefined) => Cell.fromBase64(payload!).beginParse();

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

  it("builds a native tip plus fee as two messages", async () => {
    const tx = await tonAdapter.buildWalletTransaction!(intent(TON, 100_000_000n), {
      fetch: fetchReturning({}),
      sender: SENDER,
      treasury: TREASURY,
      network: "testnet",
      now: NOW,
    });
    expect(tx.kind).toBe("ton-connect");
    expect(tx.validUntil).toBe(Math.floor(NOW.getTime() / 1000) + 300);
    expect(tx.messages).toHaveLength(2);
    expect(tx.messages[0]!.address).toBe(tonAdapter.normalizeAddress(RECIPIENT));
    expect(tx.messages[0]!.amount).toBe("1000000000");
    expect(tx.messages[1]!.address).toBe(TREASURY);
    expect(tx.messages[1]!.amount).toBe("100000000");
    const body = bodyOf(tx.messages[1]!.payload);
    expect(body.loadUint(32)).toBe(0);
    expect(body.loadStringTail()).toBe("otp-fee:AbCdEfGhJkMn");
  });

  it("skips the fee message without a treasury or a fee", async () => {
    const ctx = { fetch: fetchReturning({}), sender: SENDER, now: NOW };
    expect((await tonAdapter.buildWalletTransaction!(intent(TON, 100n), ctx)).messages).toHaveLength(1);
    expect((await tonAdapter.buildWalletTransaction!(intent(TON), { ...ctx, treasury: TREASURY })).messages).toHaveLength(1);
  });

  it("builds jetton transfers from the sender's jetton wallet", async () => {
    const jettonWallet = "0:1111111111111111111111111111111111111111111111111111111111111111";
    const calls: string[] = [];
    const recordingFetch = (async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ decoded: { jetton_wallet_address: jettonWallet } }));
    }) as unknown as typeof fetch;
    const tx = await tonAdapter.buildWalletTransaction!(intent(USDT, 125_000n), {
      fetch: recordingFetch,
      sender: SENDER,
      treasury: TREASURY,
      network: "testnet",
      now: NOW,
    });
    expect(calls[0]).toContain("testnet.tonapi.io");
    expect(calls[0]).toContain(`args=${Address.parse(SENDER).toRawString()}`);
    expect(tx.messages).toHaveLength(2);
    for (const m of tx.messages) {
      expect(m.address).toBe(Address.parse(jettonWallet).toString({ bounceable: true, urlSafe: true }));
      expect(m.amount).toBe("50000000");
    }
    const tip = bodyOf(tx.messages[0]!.payload);
    expect(tip.loadUint(32)).toBe(0x0f8a7ea5);
    tip.loadUint(64);
    expect(tip.loadCoins()).toBe(2_500_000n);
    expect(tip.loadAddress().equals(Address.parse(RECIPIENT))).toBe(true);
    expect(tip.loadAddress().equals(Address.parse(SENDER))).toBe(true);
    const fee = bodyOf(tx.messages[1]!.payload);
    fee.loadUint(32);
    fee.loadUint(64);
    expect(fee.loadCoins()).toBe(125_000n);
    expect(fee.loadAddress().equals(Address.parse(TREASURY))).toBe(true);
  });
});
