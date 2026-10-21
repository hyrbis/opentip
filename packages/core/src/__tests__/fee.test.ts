import { describe, expect, it } from "vitest";
import { computeServiceFee, defaultFeePolicy } from "../fee";
import type { Asset } from "../types";

const usdt: Asset = { chain: "ton", symbol: "USDT", decimals: 6, contract: "EQ..." } as Asset;

describe("computeServiceFee", () => {
  it("applies the floor to small tips", () => {
    const fee = computeServiceFee({ asset: usdt, minor: 1_000_000n }, defaultFeePolicy(6));
    expect(fee.minor).toBe(100_000n); // 5 % of 1.00 is 0.05, floor is 0.10
  });

  it("applies the rate to large tips", () => {
    const fee = computeServiceFee({ asset: usdt, minor: 10_000_000n }, defaultFeePolicy(6));
    expect(fee.minor).toBe(500_000n);
  });

  it("rounds up", () => {
    const fee = computeServiceFee({ asset: usdt, minor: 3n }, { bps: 500, minMinor: 0n });
    expect(fee.minor).toBe(1n);
  });

  it("rejects negative tips", () => {
    expect(() => computeServiceFee({ asset: usdt, minor: -1n }, defaultFeePolicy(6))).toThrow(RangeError);
  });
});
