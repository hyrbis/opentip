import { intentMemo, parseIntentMemo, tagAmount } from "./intent";
import type { PaymentIntent } from "./types";

/** One incoming transfer of one asset to one recipient, as an indexer reports it. */
export interface IncomingTransfer {
  readonly txHash: string;
  readonly amountMinor: bigint;
  readonly sender?: string;
  /** Text comment / memo attached to the transfer, if the chain carries one. */
  readonly memo?: string;
  readonly timestamp?: Date;
}

export interface Match {
  readonly intent: PaymentIntent;
  readonly transfer: IncomingTransfer;
}

export interface MatchResult {
  /** Pending intents paid by one transfer each. */
  readonly matched: readonly Match[];
  /** Transfers that name an intent in their memo but match no pending intent (late or duplicate). */
  readonly late: ReadonlyArray<{ readonly intentId: string; readonly transfer: IncomingTransfer }>;
}

/** The exact amount a wallet must send for this intent. */
export function expectedMinor(intent: PaymentIntent): bigint {
  return intent.tag === undefined ? intent.money.minor : tagAmount(intent.money.minor, intent.tag);
}

/** Whether one transfer pays one intent. Memo chains match by memo, tagged chains by exact amount. */
export function transferPays(intent: PaymentIntent, transfer: IncomingTransfer): boolean {
  if (intent.tag === undefined) {
    return transfer.memo === intentMemo(intent) && transfer.amountMinor >= intent.money.minor;
  }
  return transfer.amountMinor === expectedMinor(intent);
}

/**
 * Pairs transfers with pending intents of the same recipient and asset (ADR 0003, ADR 0008).
 * Each transfer pays at most one intent and each intent is paid by at most one transfer.
 * The caller passes intents that share recipient and asset with the transfers.
 */
export function matchTransfers(
  intents: readonly PaymentIntent[],
  transfers: readonly IncomingTransfer[],
): MatchResult {
  const open = new Map(intents.filter((i) => i.status === "pending").map((i) => [i.id, i]));
  const matched: Match[] = [];
  const late: Array<{ intentId: string; transfer: IncomingTransfer }> = [];

  for (const transfer of transfers) {
    let hit: PaymentIntent | undefined;
    for (const intent of open.values()) {
      if (transferPays(intent, transfer)) {
        hit = intent;
        break;
      }
    }
    if (hit) {
      open.delete(hit.id);
      matched.push({ intent: hit, transfer });
      continue;
    }
    const namedId = parseIntentMemo(transfer.memo);
    if (namedId !== null) late.push({ intentId: namedId, transfer });
  }
  return { matched, late };
}
