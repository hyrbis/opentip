import { describe, expect, it } from "vitest";
import {
  createIntent,
  intentMemo,
  isExpired,
  parseIntentMemo,
  pickFreeTag,
  readTag,
  tagAmount,
} from "../intent";
import type { Asset } from "../types";

const USDC: Asset = { chain: "base", symbol: "USDC", decimals: 6, contract: "0x...", stable: true };

describe("createIntent", () => {
  it("sets a 30 minute expiry and pending status", () => {
    const now = new Date("2026-10-21T10:00:00Z");
    const intent = createIntent({
      venueId: "v1",
      staffId: "s1",
      recipient: "0xabc",
      money: { asset: USDC, minor: 2_000_000n },
      now,
      id: "AbCdEfGhJkMn",
    });
    expect(intent.status).toBe("pending");
    expect(intent.expiresAt.toISOString()).toBe("2026-10-21T10:30:00.000Z");
    expect(isExpired(intent, new Date("2026-10-21T10:29:59Z"))).toBe(false);
    expect(isExpired(intent, new Date("2026-10-21T10:30:00Z"))).toBe(true);
  });
  it("rejects non-positive amounts", () => {
    expect(() =>
      createIntent({ venueId: "v", staffId: "s", recipient: "r", money: { asset: USDC, minor: 0n } }),
    ).toThrow(RangeError);
  });
});

describe("memo", () => {
  it("round-trips the intent id", () => {
    const intent = createIntent({
      venueId: "v",
      staffId: "s",
      recipient: "r",
      money: { asset: USDC, minor: 1n },
      id: "AbCdEfGhJkMn",
    });
    expect(intentMemo(intent)).toBe("otp:AbCdEfGhJkMn");
    expect(parseIntentMemo(" otp:AbCdEfGhJkMn ")).toBe("AbCdEfGhJkMn");
    expect(parseIntentMemo("hello")).toBeNull();
    expect(parseIntentMemo("otp:0OIl00000000")).toBeNull(); // not base58
    expect(parseIntentMemo(undefined)).toBeNull();
  });
});

describe("tagAmount", () => {
  it("replaces the last three minor units with the tag", () => {
    expect(tagAmount(5_000_000n, 417)).toBe(5_000_417n);
    expect(tagAmount(5_000_999n, 1)).toBe(5_000_001n);
  });
  it("reads the tag back", () => {
    expect(readTag(5_000_417n)).toBe(417);
    expect(readTag(tagAmount(123_456_789n, 7))).toBe(7);
  });
  it("rejects tags outside 1..999", () => {
    expect(() => tagAmount(1n, 0)).toThrow(RangeError);
    expect(() => tagAmount(1n, 1000)).toThrow(RangeError);
    expect(() => tagAmount(1n, 1.5)).toThrow(RangeError);
  });
});

describe("pickFreeTag", () => {
  it("skips used tags", () => {
    const seq = [0, 0.001, 0.999];
    let i = 0;
    const random = () => seq[i++] ?? 0.5;
    // 0 -> tag 1 (used), 0.001 -> tag 1 (used), 0.999 -> tag 999
    expect(pickFreeTag([1], random)).toBe(999);
  });
  it("keeps the tag in 1..999", () => {
    expect(pickFreeTag([], () => 0)).toBe(1);
    expect(pickFreeTag([], () => 0.9999999)).toBe(999);
  });
  it("throws when every tag is taken", () => {
    const all = Array.from({ length: 999 }, (_, i) => i + 1);
    expect(() => pickFreeTag(all)).toThrow(RangeError);
  });
});
