import type { Asset, Money } from "./types";

/** Parse a human decimal string ("5", "5.25") into minor units. Throws on bad input. */
export function parseAmount(input: string, asset: Asset): Money {
  const trimmed = input.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    throw new RangeError(`Invalid amount: "${input}"`);
  }
  const [whole, frac = ""] = trimmed.split(".") as [string, string?];
  if (frac.length > asset.decimals) {
    throw new RangeError(
      `Too many decimals for ${asset.symbol}: max ${asset.decimals}`,
    );
  }
  const padded = frac.padEnd(asset.decimals, "0");
  return { asset, minor: BigInt(whole + padded) };
}

/** Format minor units as a decimal string without trailing zeros. */
export function formatAmount(money: Money, maxFraction?: number): string {
  const { decimals } = money.asset;
  const sign = money.minor < 0n ? "-" : "";
  const abs = money.minor < 0n ? -money.minor : money.minor;
  const str = abs.toString().padStart(decimals + 1, "0");
  const whole = str.slice(0, str.length - decimals);
  let frac = decimals === 0 ? "" : str.slice(str.length - decimals);
  if (maxFraction !== undefined) frac = frac.slice(0, maxFraction);
  frac = frac.replace(/0+$/, "");
  return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

export function add(a: Money, b: Money): Money {
  assertSameAsset(a, b);
  return { asset: a.asset, minor: a.minor + b.minor };
}

export function isAtLeast(actual: Money, expected: Money): boolean {
  assertSameAsset(actual, expected);
  return actual.minor >= expected.minor;
}

export function sameAsset(a: Asset, b: Asset): boolean {
  return (
    a.chain === b.chain &&
    a.symbol === b.symbol &&
    (a.contract ?? null) === (b.contract ?? null)
  );
}

function assertSameAsset(a: Money, b: Money): void {
  if (!sameAsset(a.asset, b.asset)) {
    throw new TypeError(
      `Asset mismatch: ${a.asset.chain}/${a.asset.symbol} vs ${b.asset.chain}/${b.asset.symbol}`,
    );
  }
}
