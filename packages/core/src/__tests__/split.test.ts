import { describe, expect, it } from "vitest";
import { computeSplit } from "../split";

const sum = (r: { minor: bigint }[]) => r.reduce((a, b) => a + b.minor, 0n);

describe("computeSplit", () => {
  it("splits evenly when it divides", () => {
    const r = computeSplit(90n, [
      { staffId: "a", weight: 1 },
      { staffId: "b", weight: 1 },
      { staffId: "c", weight: 1 },
    ]);
    expect(r.map((x) => x.minor)).toEqual([30n, 30n, 30n]);
  });
  it("hands the remainder to the largest fractional parts, earlier staff first on ties", () => {
    const r = computeSplit(100n, [
      { staffId: "a", weight: 1 },
      { staffId: "b", weight: 1 },
      { staffId: "c", weight: 1 },
    ]);
    expect(r.map((x) => x.minor)).toEqual([34n, 33n, 33n]);
    expect(sum(r)).toBe(100n);
  });
  it("respects unequal weights and always sums to total", () => {
    const r = computeSplit(1_000_001n, [
      { staffId: "chef", weight: 2 },
      { staffId: "waiter", weight: 1.5 },
      { staffId: "bar", weight: 0.5 },
    ]);
    expect(sum(r)).toBe(1_000_001n);
    expect(r[0]!.minor).toBeGreaterThan(r[1]!.minor);
    expect(r[1]!.minor).toBeGreaterThan(r[2]!.minor);
  });
  it("drops zero-weight staff and rejects an empty split", () => {
    const r = computeSplit(10n, [
      { staffId: "a", weight: 0 },
      { staffId: "b", weight: 1 },
    ]);
    expect(r).toEqual([{ staffId: "b", minor: 10n }]);
    expect(() => computeSplit(10n, [{ staffId: "a", weight: 0 }])).toThrow(RangeError);
  });
});
