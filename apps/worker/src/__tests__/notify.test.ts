import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffRow, TipRow, TipToNotify, VenueRow } from "@opentip/db";

// In-memory stand-in for the database.
const store = vi.hoisted(() => ({ rows: [] as Array<{ tip: TipRow; staff: StaffRow; venue: VenueRow }> }));

vi.mock("@opentip/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@opentip/db")>();
  return {
    ...actual,
    listTipsToNotify: async () =>
      store.rows.filter((r) => r.tip.notifiedAt === null && r.staff.telegramId !== null),
    markTipNotified: async (_db: unknown, tipId: string, at: Date) => {
      const row = store.rows.find((r) => r.tip.id === tipId);
      if (row) row.tip.notifiedAt = at;
    },
  };
});

import { notify, type NotifyDeps } from "../notify";

const NOW = new Date("2026-10-28T10:00:00Z");

function venue(name = "Blue Cup"): VenueRow {
  return {
    id: "v1",
    slug: "blue-cup",
    name,
    city: null,
    defaultChain: "ton",
    ownerTelegramId: null,
    claimCode: null,
    createdAt: NOW,
  };
}

function staff(telegramId: bigint | null = 777n): StaffRow {
  return {
    id: "s1",
    venueId: "v1",
    telegramId,
    slug: "anna",
    displayName: "Anna",
    role: null,
    avatarUrl: null,
    inviteCode: null,
    active: true,
    kind: "person",
    poolShare: 1,
    createdAt: NOW,
  };
}

function tip(id: string, overrides: Partial<TipRow> = {}): TipRow {
  return {
    id,
    intentId: null,
    staffId: "s1",
    venueId: "v1",
    chain: "ton",
    assetSymbol: "TON",
    decimals: 9,
    amountMinor: 500_000_000n,
    txHash: `tx_${id}`,
    sender: null,
    feeMinor: 0n,
    unmatched: false,
    confirmedAt: NOW,
    notifiedAt: null,
    ...overrides,
  };
}

function row(t: TipRow, s = staff(), v = venue()): TipToNotify {
  return { tip: t, staff: s, venue: v };
}

interface Call {
  url: string;
  body: { chat_id: string; text: string; parse_mode: string; disable_web_page_preview: boolean };
}

/** Fake fetch: records calls and answers with the programmed status. */
function fakeFetch(answer: { status: number; body?: unknown } | Error = { status: 200, body: { ok: true } }) {
  const calls: Call[] = [];
  const state = { answer };
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) as Call["body"] });
    if (state.answer instanceof Error) throw state.answer;
    return new Response(JSON.stringify(state.answer.body ?? {}), { status: state.answer.status });
  }) as typeof fetch;
  return { fn, calls, state };
}

function deps(fetchFn: typeof fetch, lines: string[] = []): NotifyDeps {
  return {
    db: {} as never,
    fetch: fetchFn,
    botToken: "123:abc",
    explorerUrl: (chain, txHash) => `https://explorer.test/${chain}/${txHash}`,
    log: (line) => lines.push(line),
    now: () => NOW,
  };
}

beforeEach(() => {
  store.rows = [];
});

describe("notify", () => {
  it("sends one message per tip and marks it notified", async () => {
    store.rows.push(row(tip("t1")), row(tip("t2", { feeMinor: 1n, unmatched: true })));
    const f = fakeFetch();
    const stats = await notify(deps(f.fn));

    expect(stats).toEqual({ sent: 2, failed: 0 });
    expect(f.calls).toHaveLength(2);
    const first = f.calls[0]!;
    expect(first.url).toBe("https://api.telegram.org/bot123:abc/sendMessage");
    expect(first.body).toMatchObject({ chat_id: "777", parse_mode: "HTML", disable_web_page_preview: true });
    expect(first.body.text).toBe(
      '💸 <b>0.5 TON</b>\nBlue Cup\n<a href="https://explorer.test/ton/tx_t1">View transaction</a>',
    );
    expect(f.calls[1]!.body.text).toContain("Blue Cup · late payment\nGuest covered the service fee.");
    expect(store.rows.every((r) => r.tip.notifiedAt?.getTime() === NOW.getTime())).toBe(true);
  });

  it("marks the tip notified on a 403 and does not send it again", async () => {
    store.rows.push(row(tip("t1")));
    const f = fakeFetch({ status: 403, body: { ok: false, description: "Forbidden: bot was blocked by the user" } });
    const lines: string[] = [];

    expect(await notify(deps(f.fn, lines))).toEqual({ sent: 0, failed: 1 });
    expect(lines).toEqual(["notify t1: telegram 403 Forbidden: bot was blocked by the user"]);
    expect(store.rows[0]!.tip.notifiedAt).not.toBeNull();

    expect(await notify(deps(f.fn))).toEqual({ sent: 0, failed: 0 });
    expect(f.calls).toHaveLength(1);
  });

  it("leaves the tip on a 500 and retries it on the next call", async () => {
    store.rows.push(row(tip("t1")));
    const f = fakeFetch({ status: 500 });

    expect(await notify(deps(f.fn))).toEqual({ sent: 0, failed: 1 });
    expect(store.rows[0]!.tip.notifiedAt).toBeNull();

    f.state.answer = { status: 200, body: { ok: true } };
    expect(await notify(deps(f.fn))).toEqual({ sent: 1, failed: 0 });
    expect(f.calls).toHaveLength(2);
    expect(store.rows[0]!.tip.notifiedAt).not.toBeNull();
  });

  it("counts a fetch that throws as failed and keeps the row", async () => {
    store.rows.push(row(tip("t1")), row(tip("t2")));
    const f = fakeFetch(new Error("network down"));
    const lines: string[] = [];

    expect(await notify(deps(f.fn, lines))).toEqual({ sent: 0, failed: 2 });
    expect(f.calls).toHaveLength(2);
    expect(lines[0]).toBe("notify t1: network down");
    expect(store.rows.every((r) => r.tip.notifiedAt === null)).toBe(true);
  });

  it("escapes HTML in the venue name", async () => {
    store.rows.push(row(tip("t1"), staff(), venue("A & B <Bar>")));
    const f = fakeFetch();
    await notify(deps(f.fn));
    expect(f.calls[0]!.body.text).toContain("\nA &amp; B &lt;Bar&gt;\n");
  });

  it("skips staff without Telegram", async () => {
    store.rows.push(row(tip("t1"), staff(null)));
    const f = fakeFetch();
    expect(await notify(deps(f.fn))).toEqual({ sent: 0, failed: 0 });
    expect(f.calls).toHaveLength(0);
  });
});
