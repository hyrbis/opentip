import { describe, expect, it } from "vitest";
import { createIntent } from "../intent";
import { expectedMinor, matchTransfers, type IncomingTransfer } from "../match";
import type { Asset } from "../types";

const USDT: Asset = { chain: "ton", symbol: "USDT", decimals: 6, contract: "EQ..", stable: true };
const USDC: Asset = { chain: "base", symbol: "USDC", decimals: 6, contract: "0x..", stable: true };
const NOW = new Date("2026-10-21T10:00:00Z");

const memoIntent = (id: string, minor: bigint) =>
  createIntent({ id, venueId: "v", staffId: "s", recipient: "r", money: { asset: USDT, minor }, now: NOW });
const tagIntent = (id: string, minor: bigint, tag: number) =>
  createIntent({ id, venueId: "v", staffId: "s", recipient: "r", money: { asset: USDC, minor }, tag, now: NOW });

const t = (txHash: string, amountMinor: bigint, memo?: string): IncomingTransfer => ({
  txHash,
  amountMinor,
  ...(memo !== undefined ? { memo } : {}),
});

describe("matchTransfers", () => {
  it("matches memo chains by memo and at-least amount", () => {
    const a = memoIntent("AAAAAAAAAAAA", 2_000_000n);
    const b = memoIntent("BBBBBBBBBBBB", 5_000_000n);
    const result = matchTransfers(
      [a, b],
      [t("tx1", 5_000_000n, "otp:BBBBBBBBBBBB"), t("tx2", 1_999_999n, "otp:AAAAAAAAAAAA"), t("tx3", 2_000_000n, "otp:AAAAAAAAAAAA")],
    );
    expect(result.matched.map((m) => [m.intent.id, m.transfer.txHash])).toEqual([
      ["BBBBBBBBBBBB", "tx1"],
      ["AAAAAAAAAAAA", "tx3"],
    ]);
    // tx2 names intent A but is short, so it is late, not matched.
    expect(result.late).toEqual([{ intentId: "AAAAAAAAAAAA", transfer: t("tx2", 1_999_999n, "otp:AAAAAAAAAAAA") }]);
  });

  it("matches tagged chains by exact amount only", () => {
    const a = tagIntent("AAAAAAAAAAAA", 5_000_000n, 417);
    const b = tagIntent("BBBBBBBBBBBB", 5_000_000n, 418);
    expect(expectedMinor(a)).toBe(5_000_417n);
    const result = matchTransfers([a, b], [t("tx1", 5_000_000n), t("tx2", 5_000_418n), t("tx3", 5_000_417n)]);
    expect(result.matched.map((m) => [m.intent.id, m.transfer.txHash])).toEqual([
      ["BBBBBBBBBBBB", "tx2"],
      ["AAAAAAAAAAAA", "tx3"],
    ]);
    expect(result.late).toEqual([]);
  });

  it("pays each intent once and reports a duplicate as late", () => {
    const a = memoIntent("AAAAAAAAAAAA", 1_000_000n);
    const result = matchTransfers([a], [t("tx1", 1_000_000n, "otp:AAAAAAAAAAAA"), t("tx2", 1_000_000n, "otp:AAAAAAAAAAAA")]);
    expect(result.matched).toHaveLength(1);
    expect(result.late.map((l) => l.transfer.txHash)).toEqual(["tx2"]);
  });

  it("ignores transfers without a memo on memo chains and non-pending intents", () => {
    const paid = { ...memoIntent("AAAAAAAAAAAA", 1_000_000n), status: "confirmed" as const };
    const result = matchTransfers([paid], [t("tx1", 1_000_000n, "otp:AAAAAAAAAAAA"), t("tx2", 9_000_000n)]);
    expect(result.matched).toEqual([]);
    expect(result.late.map((l) => l.transfer.txHash)).toEqual(["tx1"]);
  });
});
