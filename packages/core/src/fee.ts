import type { Money } from "./types";

export interface FeePolicy {
  /** Fee as basis points of the tip. 500 = 5 %. */
  readonly bps: number;
  /** Floor in minor units. Keeps small tips from producing a dust fee. */
  readonly minMinor: bigint;
}

/** Default policy: 5 % with a floor of 0.10 of the asset unit. */
export function defaultFeePolicy(decimals: number): FeePolicy {
  return { bps: 500, minMinor: decimals >= 1 ? 10n ** BigInt(decimals - 1) : 1n };
}

/**
 * Service fee the guest pays on top of the tip (ADR 0007).
 * Rounds up so the fee never falls below `bps` of the tip.
 */
export function computeServiceFee(tip: Money, policy: FeePolicy): Money {
  if (tip.minor < 0n) throw new RangeError("tip must be >= 0");
  if (policy.bps < 0 || !Number.isInteger(policy.bps)) throw new RangeError("bps must be a non-negative integer");
  const scaled = tip.minor * BigInt(policy.bps);
  const byRate = (scaled + 9_999n) / 10_000n;
  const minor = byRate > policy.minMinor ? byRate : policy.minMinor;
  return { asset: tip.asset, minor };
}
