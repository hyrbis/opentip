import { getAdapter, type ChainAdapter, type VerifyContext } from "@opentip/chains";
import {
  isExpired,
  matchTransfers,
  parseFeeMemo,
  type Asset,
  type ChainId,
  type IncomingTransfer,
  type PaymentIntent,
} from "@opentip/core";
import {
  confirmIntent,
  expireIntents,
  findIntent,
  listPendingIntents,
  recordFee,
  recordLateTip,
  toPaymentIntent,
  type Db,
  type IntentRow,
} from "@opentip/db";

export interface SweepDeps {
  db: Db;
  verifyContext: (chain: ChainId, since: Date) => VerifyContext;
  treasuries: Array<{ chain: ChainId; address: string }>;
  log: (line: string) => void;
  now?: () => Date;
}

export interface SweepStats {
  expired: number;
  groups: number;
  confirmed: number;
  late: number;
  fees: number;
  errors: number;
}

interface Group {
  chain: ChainId;
  recipient: string;
  asset: Asset;
  rows: IntentRow[];
  intents: PaymentIntent[];
}

/** Buckets pending intents by (chain, recipient, asset) so one indexer call serves the bucket. */
function groupIntents(rows: IntentRow[]): Group[] {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const intent = toPaymentIntent(row);
    const key = `${row.chain}|${row.recipient}|${row.assetSymbol}|${row.assetContract ?? ""}`;
    let group = groups.get(key);
    if (!group) {
      group = { chain: row.chain, recipient: row.recipient, asset: intent.money.asset, rows: [], intents: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
    group.intents.push(intent);
  }
  return [...groups.values()];
}

/** Verifies one bucket through `listIncoming` and writes the results. */
async function sweepGroup(group: Group, adapter: ChainAdapter, deps: SweepDeps, stats: SweepStats): Promise<void> {
  const since = group.rows.reduce((min, r) => (r.createdAt < min ? r.createdAt : min), group.rows[0]!.createdAt);
  const transfers = await adapter.listIncoming!(group.recipient, group.asset, deps.verifyContext(group.chain, since));
  const result = matchTransfers(group.intents, transfers);
  const byId = new Map(group.rows.map((r) => [r.id, r]));

  for (const { intent, transfer } of result.matched) {
    const row = byId.get(intent.id)!;
    const inserted = await confirmIntent(deps.db, row, transfer);
    stats.confirmed += 1;
    deps.log(`confirmed ${intent.id} ${transfer.amountMinor} ${group.asset.symbol} tx=${transfer.txHash}${inserted ? "" : " (tip already recorded)"}`);
  }
  for (const { intentId, transfer } of result.late) {
    // A payment that names an intent of this wallet but could not pay it: closed, expired or short.
    const row = byId.get(intentId) ?? (await findIntent(deps.db, intentId));
    if (!row || row.recipient !== group.recipient) continue;
    if (await recordLateTip(deps.db, row, transfer)) {
      stats.late += 1;
      deps.log(`late ${intentId} ${transfer.amountMinor} ${group.asset.symbol} tx=${transfer.txHash}`);
    }
  }
}

/** Fallback for chains without `listIncoming`: one indexer call per intent. */
async function verifyOneByOne(group: Group, adapter: ChainAdapter, deps: SweepDeps, stats: SweepStats): Promise<void> {
  for (const [i, intent] of group.intents.entries()) {
    const row = group.rows[i]!;
    const check = await adapter.verifyPayment(intent, deps.verifyContext(group.chain, row.createdAt));
    if (check.status === "confirmed") {
      await confirmIntent(deps.db, row, {
        txHash: check.txHash,
        amountMinor: check.observedMinor,
        ...(check.sender ? { sender: check.sender } : {}),
      });
      stats.confirmed += 1;
      deps.log(`confirmed ${intent.id} ${check.observedMinor} ${group.asset.symbol} tx=${check.txHash}`);
    } else if (check.status === "failed") {
      stats.errors += 1;
      deps.log(`verify ${intent.id}: ${check.reason}`);
    }
  }
}

/** Reads the treasury wallets and attaches each `otp-fee:<id>` transfer to its tip. */
async function sweepFees(deps: SweepDeps, since: Date, stats: SweepStats): Promise<void> {
  for (const { chain, address } of deps.treasuries) {
    const adapter = getAdapter(chain);
    if (!adapter.listIncoming) continue;
    for (const asset of adapter.assets) {
      let transfers: IncomingTransfer[];
      try {
        transfers = await adapter.listIncoming(address, asset, deps.verifyContext(chain, since));
      } catch (error) {
        stats.errors += 1;
        deps.log(`fees ${chain}/${asset.symbol}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      for (const transfer of transfers) {
        const intentId = parseFeeMemo(transfer.memo);
        if (intentId === null) continue;
        if (await recordFee(deps.db, intentId, transfer.amountMinor)) {
          stats.fees += 1;
          deps.log(`fee ${intentId} ${transfer.amountMinor} ${asset.symbol} tx=${transfer.txHash}`);
        }
      }
    }
  }
}

/**
 * One pass over everything that waits for the chain: expire stale intents, verify the
 * rest per wallet, record fees. Indexer errors are logged and retried on the next pass.
 */
export async function sweep(deps: SweepDeps, feesSince: Date): Promise<SweepStats> {
  const now = deps.now?.() ?? new Date();
  const stats: SweepStats = { expired: 0, groups: 0, confirmed: 0, late: 0, fees: 0, errors: 0 };

  const pending = await listPendingIntents(deps.db);
  const groups = groupIntents(pending);
  stats.groups = groups.length;

  for (const group of groups) {
    const adapter = getAdapter(group.chain);
    try {
      if (adapter.listIncoming) await sweepGroup(group, adapter, deps, stats);
      else await verifyOneByOne(group, adapter, deps, stats);
    } catch (error) {
      stats.errors += 1;
      deps.log(`sweep ${group.chain} ${group.recipient}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Expire after checking the chain, so a payment sent in the last minute is not lost.
  const stale = pending.filter((row) => isExpired(toPaymentIntent(row), now));
  if (stale.length > 0) stats.expired = await expireIntents(deps.db, now);

  await sweepFees(deps, feesSince, stats);
  return stats;
}
