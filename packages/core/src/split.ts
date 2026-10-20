export interface SplitShare {
  readonly staffId: string;
  readonly weight: number;
}

export interface SplitResult {
  readonly staffId: string;
  readonly minor: bigint;
}

const WEIGHT_SCALE = 1_000_000;

/**
 * Split `total` minor units by weights. Uses largest-remainder rounding so the
 * shares always sum to `total` and nobody loses a unit to truncation.
 * Ties go to the staff member listed first.
 */
export function computeSplit(total: bigint, shares: readonly SplitShare[]): SplitResult[] {
  if (total < 0n) throw new RangeError("total must be >= 0");
  const active = shares
    .filter((s) => s.weight > 0)
    .map((s) => ({ staffId: s.staffId, w: BigInt(Math.round(s.weight * WEIGHT_SCALE)) }));
  if (active.length === 0) throw new RangeError("at least one positive weight is required");

  const weightSum = active.reduce((acc, s) => acc + s.w, 0n);

  const parts = active.map((s) => {
    const numerator = total * s.w;
    return {
      staffId: s.staffId,
      floor: numerator / weightSum,
      remainder: numerator % weightSum,
    };
  });

  let leftover = total - parts.reduce((acc, p) => acc + p.floor, 0n);

  const byRemainder = parts
    .map((p, index) => ({ index, remainder: p.remainder }))
    .sort((a, b) => {
      if (a.remainder === b.remainder) return a.index - b.index;
      return a.remainder > b.remainder ? -1 : 1;
    });

  const result: SplitResult[] = parts.map((p) => ({ staffId: p.staffId, minor: p.floor }));
  for (const { index } of byRemainder) {
    if (leftover === 0n) break;
    const current = result[index]!;
    result[index] = { staffId: current.staffId, minor: current.minor + 1n };
    leftover -= 1n;
  }
  return result;
}
