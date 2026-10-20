import { describe, expect, it } from "vitest";
import { formatAmount, parseAmount } from "../money";
import type { Asset } from "../types";

const USDT: Asset = { chain: "ton", symbol: "USDT", decimals: 6, contract: "EQ...", stable: true };
const TON: Asset = { chain: "ton", symbol: "TON", decimals: 9, stable: false };

describe("parseAmount", () => {
  it("parses whole and fractional amounts", () => {
    expect(parseAmount("5", USDT).minor).toBe(5_000_000n);
    expect(parseAmount("5.25", USDT).minor).toBe(5_250_000n);
    expect(parseAmount("0.1", TON).minor).toBe(100_000_000n);
  });
  it("rejects bad input", () => {
    expect(() => parseAmount("abc", USDT)).toThrow(RangeError);
    expect(() => parseAmount("1.1234567", USDT)).toThrow(/decimals/);
    expect(() => parseAmount("-1", USDT)).toThrow(RangeError);
  });
});

describe("formatAmount", () => {
  it("round-trips without trailing zeros", () => {
    expect(formatAmount({ asset: USDT, minor: 5_250_000n })).toBe("5.25");
    expect(formatAmount({ asset: USDT, minor: 5_000_000n })).toBe("5");
    expect(formatAmount({ asset: TON, minor: 1n })).toBe("0.000000001");
  });
  it("limits fraction digits when asked", () => {
    expect(formatAmount({ asset: USDT, minor: 5_000_417n }, 2)).toBe("5");
    expect(formatAmount({ asset: USDT, minor: 5_129_417n }, 2)).toBe("5.12");
  });
});
