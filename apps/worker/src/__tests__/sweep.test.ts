import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChainAdapter } from "@opentip/chains";
import type { IncomingTransfer } from "@opentip/core";
import type { IntentRow, NewTipRow } from "@opentip/db";

// In-memory stand-ins for the database and the TON indexer.
const store = vi.hoisted(() => ({
  intents: [] as IntentRow[],
  tips: [] as NewTipRow[],
  incoming: new Map<string, IncomingTransfer[]>(),
}));

vi.mock("@opentip/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@opentip/db")>();
  return {
    ...actual,
    listPendingIntents: async () => store.intents.filter((r) => r.status === "pending"),
    findIntent: async (_db: unknown, id: string) => store.intents.find((r) => r.id === id) ?? null,
    expireIntents: async (_db: unknown, now: Date) => {
      let n = 0;
      for (const r of store.intents) {
        if (r.status === "pending" && r.expiresAt < now) {
          r.status = "expired";
          n += 1;
        }
      }
      return n;
    },
    confirmIntent: async (_db: unknown, row: IntentRow, t: { txHash: string; amountMinor: bigint }) => {
      row.status = "confirmed";
      if (store.tips.some((x) => x.txHash === t.txHash)) return false;
      store.tips.push({ id: `tip_${t.txHash}`, intentId: row.id, staffId: row.staffId, venueId: row.venueId, chain: row.chain, assetSymbol: row.assetSymbol, decimals: row.decimals, amountMinor: t.amountMinor, txHash: t.txHash, unmatched: false, feeMinor: 0n });
      return true;
    },
    recordLateTip: async (_db: unknown, row: IntentRow, t: { txHash: string; amountMinor: bigint }) => {
      if (store.tips.some((x) => x.txHash === t.txHash)) return false;
      store.tips.push({ id: `tip_${t.txHash}`, intentId: row.id, staffId: row.staffId, venueId: row.venueId, chain: row.chain, assetSymbol: row.assetSymbol, decimals: row.decimals, amountMinor: t.amountMinor, txHash: t.txHash, unmatched: true, feeMinor: 0n });
      return true;
    },
    recordFee: async (_db: unknown, intentId: string, feeMinor: bigint) => {
      const tip = store.tips.find((x) => x.intentId === intentId && x.feeMinor === 0n);
      if (!tip) return false;
      tip.feeMinor = feeMinor;
      return true;
    },
  };
});

vi.mock("@opentip/chains", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@opentip/chains")>();
  const fake: ChainAdapter = {
    ...actual.tonAdapter,
    listIncoming: async (recipient) => store.incoming.get(recipient) ?? [],
  };
  return { ...actual, getAdapter: () => fake };
});

import { sweep } from "../sweep";

const NOW = new Date("2026-10-21T10:00:00Z");
const TON = { chain: "ton" as const, assetSymbol: "TON", assetContract: null, decimals: 9 };

function intent(id: string, recipient: string, amountMinor: bigint, createdAt = NOW): IntentRow {
  return {
    id,
    venueId: "v",
    staffId: "s",
    recipient,
    amountMinor,
    exactMinor: amountMinor,
    reference: null,
    tag: null,
    feeMinor: 0n,
    status: "pending",
    createdAt,
    expiresAt: new Date(createdAt.getTime() + 30 * 60 * 1000),
    ...TON,
  };
}

const deps = () => ({
  db: {} as never,
  verifyContext: (_chain: unknown, since: Date) => ({ fetch: globalThis.fetch, since }),
  treasuries: [{ chain: "ton" as const, address: "TREASURY" }],
  log: () => {},
  now: () => new Date(NOW.getTime() + 60_000),
});

beforeEach(() => {
  store.intents = [];
  store.tips = [];
  store.incoming = new Map();
});

describe("sweep", () => {
  it("confirms matched intents with one indexer call per wallet", async () => {
    store.intents.push(intent("AAAAAAAAAAAA", "W1", 500_000_000n), intent("BBBBBBBBBBBB", "W1", 1_000_000_000n), intent("CCCCCCCCCCCC", "W2", 1n));
    store.incoming.set("W1", [
      { txHash: "t1", amountMinor: 1_000_000_000n, memo: "otp:BBBBBBBBBBBB" },
      { txHash: "t2", amountMinor: 500_000_000n, memo: "otp:AAAAAAAAAAAA" },
    ]);
    const stats = await sweep(deps(), NOW);
    expect(stats).toMatchObject({ groups: 2, confirmed: 2, late: 0, expired: 0, errors: 0 });
    expect(store.intents.map((r) => r.status)).toEqual(["confirmed", "confirmed", "pending"]);
    expect(store.tips.map((t) => t.txHash).sort()).toEqual(["t1", "t2"]);
  });

  it("records a late payment as an unmatched tip and expires stale intents", async () => {
    const old = new Date(NOW.getTime() - 60 * 60 * 1000);
    store.intents.push(intent("AAAAAAAAAAAA", "W1", 500_000_000n, old), intent("BBBBBBBBBBBB", "W1", 1n));
    store.incoming.set("W1", [{ txHash: "t9", amountMinor: 100n, memo: "otp:AAAAAAAAAAAA" }]);
    const stats = await sweep(deps(), NOW);
    expect(stats).toMatchObject({ confirmed: 0, late: 1, expired: 1 });
    expect(store.tips).toHaveLength(1);
    expect(store.tips[0]).toMatchObject({ intentId: "AAAAAAAAAAAA", unmatched: true });
    expect(store.intents[0]!.status).toBe("expired");
  });

  it("attaches treasury fee transfers to their tips", async () => {
    store.intents.push(intent("AAAAAAAAAAAA", "W1", 500_000_000n));
    store.incoming.set("W1", [{ txHash: "t1", amountMinor: 500_000_000n, memo: "otp:AAAAAAAAAAAA" }]);
    store.incoming.set("TREASURY", [
      { txHash: "f1", amountMinor: 100_000_000n, memo: "otp-fee:AAAAAAAAAAAA" },
      { txHash: "f2", amountMinor: 5n, memo: "hello" },
    ]);
    const stats = await sweep(deps(), NOW);
    expect(stats.fees).toBe(1);
    expect(store.tips[0]!.feeMinor).toBe(100_000_000n);
    // A second pass does not count the same fee twice.
    expect((await sweep(deps(), NOW)).fees).toBe(0);
  });
});
