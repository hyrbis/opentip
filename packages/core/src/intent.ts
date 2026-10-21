import type { Money, PaymentIntent } from "./types";
import { INTENT_ID_PATTERN, shortId } from "./id";

export const INTENT_TTL_MS = 30 * 60 * 1000;

export interface CreateIntentInput {
  venueId: string;
  staffId: string;
  recipient: string;
  money: Money;
  now?: Date;
  id?: string;
  tag?: number;
  reference?: string;
  feeMinor?: bigint;
}

export function createIntent(input: CreateIntentInput): PaymentIntent {
  const now = input.now ?? new Date();
  if (input.money.minor <= 0n) {
    throw new RangeError("Tip amount must be positive");
  }
  return {
    id: input.id ?? shortId(),
    venueId: input.venueId,
    staffId: input.staffId,
    recipient: input.recipient,
    money: input.money,
    createdAt: now,
    expiresAt: new Date(now.getTime() + INTENT_TTL_MS),
    status: "pending",
    ...(input.tag !== undefined ? { tag: input.tag } : {}),
    ...(input.reference !== undefined ? { reference: input.reference } : {}),
    ...(input.feeMinor !== undefined && input.feeMinor > 0n ? { feeMinor: input.feeMinor } : {}),
  };
}

export function isExpired(intent: PaymentIntent, now: Date = new Date()): boolean {
  return intent.status === "pending" && now.getTime() >= intent.expiresAt.getTime();
}

/** Memo written into the transfer on chains that support one. */
export function intentMemo(intent: PaymentIntent): string {
  return `otp:${intent.id}`;
}

/** Memo written into the service fee transfer, so the treasury ledger can match it. */
export function feeMemo(intent: PaymentIntent): string {
  return `otp-fee:${intent.id}`;
}

/** Reads the intent id from a fee memo (`otp-fee:<id>`), or null. */
export function parseFeeMemo(memo: string | null | undefined): string | null {
  if (!memo) return null;
  const trimmed = memo.trim();
  if (!trimmed.startsWith("otp-fee:")) return null;
  const id = trimmed.slice(8);
  return INTENT_ID_PATTERN.test(id) ? id : null;
}

export function parseIntentMemo(memo: string | null | undefined): string | null {
  if (!memo) return null;
  const trimmed = memo.trim();
  if (!trimmed.startsWith("otp:")) return null;
  const id = trimmed.slice(4);
  return INTENT_ID_PATTERN.test(id) ? id : null;
}

/**
 * For memo-less chains: encode a tag into the last `tagDigits` minor units so the
 * exact amount identifies the intent. The guest sees the rounded amount.
 */
export function tagAmount(minor: bigint, tag: number, tagDigits = 3): bigint {
  const mod = 10n ** BigInt(tagDigits);
  if (!Number.isInteger(tag) || tag <= 0 || BigInt(tag) >= mod) {
    throw new RangeError(`tag must be an integer in 1..${mod - 1n}`);
  }
  const base = minor - (minor % mod);
  return base + BigInt(tag);
}

/** Reads the tag back from a tagged amount. */
export function readTag(minor: bigint, tagDigits = 3): number {
  return Number(minor % 10n ** BigInt(tagDigits));
}

/**
 * Picks a random tag in 1..999 that is not in `used`. The caller passes the tags
 * of open intents for the same recipient and asset.
 */
export function pickFreeTag(
  used: Iterable<number>,
  random: () => number = Math.random,
  tagDigits = 3,
): number {
  const max = 10 ** tagDigits - 1;
  const taken = new Set(used);
  if (taken.size >= max) throw new RangeError("no free amount tag");
  for (;;) {
    const tag = 1 + Math.floor(random() * max);
    if (!taken.has(tag)) return tag;
  }
}
