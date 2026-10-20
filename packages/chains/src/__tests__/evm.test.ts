import { afterEach, describe, expect, it, vi } from "vitest";
import { getAdapter } from "../registry";
import { createIntent, type Asset } from "@opentip/core";
import { BASE_ASSETS, BASE_USDC, TRANSFER_TOPIC, baseAdapter } from "../adapters/evm/index";

// vitalik.eth in EIP-55 checksummed form.
const RECIPIENT = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
// Ethereum USDC contract, used here only as a valid checksummed sender address.
const SENDER = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const USDC = BASE_ASSETS[0]!;
const LATEST = 0x1000000n;

const intent = (tag: number | null = 417, asset: Asset = USDC) =>
  createIntent({
    venueId: "v",
    staffId: "s",
    recipient: RECIPIENT,
    money: { asset, minor: 5_000_000n },
    id: "AbCdEfGhJkMn",
    now: new Date("2026-10-21T10:00:00Z"),
    ...(tag !== null ? { tag } : {}),
  });

const pad32 = (hex: string) => `0x${hex.toLowerCase().padStart(64, "0")}`;
const addressTopic = (address: string) => pad32(address.slice(2));

interface RpcCall {
  url: string;
  method: string;
  params: unknown[];
}

/** Mock JSON-RPC node: answers by method and records every call. */
function rpcNode(logs: unknown[]) {
  const calls: RpcCall[] = [];
  const mockFetch = (async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { id: number; method: string; params: unknown[] };
    calls.push({ url, method: body.method, params: body.params });
    const result = body.method === "eth_blockNumber" ? `0x${LATEST.toString(16)}` : logs;
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }));
  }) as unknown as typeof fetch;
  return { fetch: mockFetch, calls };
}

const transferLog = (minor: bigint) => ({
  transactionHash: "0xabc",
  data: pad32(minor.toString(16)),
  topics: [TRANSFER_TOPIC, addressTopic(SENDER), addressTopic(RECIPIENT)],
});

describe("evm adapter (base)", () => {
  it("is registered", () => {
    expect(getAdapter("base")).toBe(baseAdapter);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates and normalizes addresses", () => {
    const lower = RECIPIENT.toLowerCase();
    const upper = `0x${RECIPIENT.slice(2).toUpperCase()}`;
    expect(baseAdapter.validateAddress(RECIPIENT)).toBe(true);
    expect(baseAdapter.validateAddress(lower)).toBe(true);
    expect(baseAdapter.validateAddress(upper)).toBe(true);
    expect(baseAdapter.validateAddress("0xD8da6bf26964af9d7eed9e03e53415d37aa96045")).toBe(false);
    expect(baseAdapter.validateAddress(RECIPIENT.slice(0, -1))).toBe(false);
    expect(baseAdapter.validateAddress("not-an-address")).toBe(false);
    expect(baseAdapter.normalizeAddress(lower)).toBe(RECIPIENT);
    expect(() => baseAdapter.normalizeAddress("not-an-address")).toThrow("Invalid EVM address");
  });

  it("builds an EIP-681 token transfer link with the tagged amount", () => {
    const req = baseAdapter.buildPaymentRequest(intent());
    expect(req.uri).toBe(
      "ethereum:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913@8453/transfer?address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&uint256=5000417",
    );
    expect(req.qrPayload).toBe(req.uri);
    expect(req.exactMinor).toBe(5_000_417n);
    expect(req.memo).toBeUndefined();
  });

  it("throws without a tag or for a native asset", () => {
    expect(() => baseAdapter.buildPaymentRequest(intent(null))).toThrow("EVM intent needs an amount tag");
    const native: Asset = { chain: "base", symbol: "ETH", decimals: 18, stable: false };
    expect(() => baseAdapter.buildPaymentRequest(intent(417, native))).toThrow(
      "Native transfers are not supported",
    );
  });

  it("confirms a Transfer log with the tagged amount", async () => {
    vi.spyOn(Date, "now").mockReturnValue(new Date("2026-10-21T10:05:00Z").getTime());
    const i = intent();
    const node = rpcNode([transferLog(5_000_417n)]);
    const check = await baseAdapter.verifyPayment(i, { fetch: node.fetch, since: i.createdAt });
    expect(check).toEqual({ status: "confirmed", txHash: "0xabc", observedMinor: 5_000_417n, sender: SENDER });

    const getLogs = node.calls.find((c) => c.method === "eth_getLogs")!;
    const filter = getLogs.params[0] as { fromBlock: string; toBlock: string; address: string; topics: unknown[] };
    expect(filter.address).toBe(BASE_USDC.toLowerCase());
    expect(filter.topics).toEqual([TRANSFER_TOPIC, null, addressTopic(RECIPIENT)]);
    expect(filter.toBlock).toBe("latest");
    // 5 minutes at 2 s per block is 150 blocks, plus a 50 block margin.
    expect(BigInt(filter.fromBlock)).toBe(LATEST - 200n);
    expect(BigInt(filter.fromBlock) < LATEST).toBe(true);
    expect(node.calls[0]!.url).toBe("https://mainnet.base.org");
  });

  it("stays pending for an untagged amount or no logs", async () => {
    const i = intent();
    const untagged = rpcNode([transferLog(5_000_000n)]);
    expect(await baseAdapter.verifyPayment(i, { fetch: untagged.fetch, since: i.createdAt })).toEqual({
      status: "pending",
    });
    const empty = rpcNode([]);
    expect(await baseAdapter.verifyPayment(i, { fetch: empty.fetch, since: i.createdAt })).toEqual({
      status: "pending",
    });
  });

  it("skips removed logs", async () => {
    const i = intent();
    const node = rpcNode([{ ...transferLog(5_000_417n), removed: true }]);
    expect(await baseAdapter.verifyPayment(i, { fetch: node.fetch, since: i.createdAt })).toEqual({
      status: "pending",
    });
  });

  it("reports an HTTP error as failed", async () => {
    const i = intent();
    const failingFetch = (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch;
    const check = await baseAdapter.verifyPayment(i, { fetch: failingFetch, since: i.createdAt });
    expect(check).toEqual({ status: "failed", reason: "rpc eth_blockNumber: HTTP 500" });
  });

  it("reports a JSON-RPC error as failed", async () => {
    const i = intent();
    const errorFetch = (async () =>
      new Response(
        JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32005, message: "limit exceeded" } }),
      )) as unknown as typeof fetch;
    const check = await baseAdapter.verifyPayment(i, { fetch: errorFetch, since: i.createdAt });
    expect(check).toEqual({ status: "failed", reason: "rpc eth_blockNumber: limit exceeded" });
  });

  it("uses ctx.rpcUrl when given", async () => {
    const i = intent();
    const node = rpcNode([]);
    await baseAdapter.verifyPayment(i, { fetch: node.fetch, since: i.createdAt, rpcUrl: "https://rpc.example/base" });
    expect(node.calls.map((c) => c.url)).toEqual(["https://rpc.example/base", "https://rpc.example/base"]);
  });
});
