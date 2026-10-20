import { and, eq, isNull } from "drizzle-orm";
import type { IntentStatus } from "@opentip/core";
import type { Db } from "./index";
import { paymentIntents, staff, tips, venues, wallets } from "./schema";

export type VenueRow = typeof venues.$inferSelect;
export type StaffRow = typeof staff.$inferSelect;
export type WalletRow = typeof wallets.$inferSelect;
export type IntentRow = typeof paymentIntents.$inferSelect;
export type NewIntentRow = typeof paymentIntents.$inferInsert;
export type NewTipRow = typeof tips.$inferInsert;

export interface GuestTarget {
  venue: VenueRow;
  staff: StaffRow;
  wallets: WalletRow[];
}

/** Loads an active staff member and their wallets by venue and staff slug. */
export async function findStaffForGuest(
  db: Db,
  venueSlug: string,
  staffSlug: string,
): Promise<GuestTarget | null> {
  const rows = await db
    .select({ venue: venues, staff })
    .from(staff)
    .innerJoin(venues, eq(staff.venueId, venues.id))
    .where(and(eq(venues.slug, venueSlug), eq(staff.slug, staffSlug), eq(staff.active, true)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const staffWallets = await db.select().from(wallets).where(eq(wallets.staffId, row.staff.id));
  return { venue: row.venue, staff: row.staff, wallets: staffWallets };
}

/** Tags of pending intents for one recipient and asset. Used to pick a free amount tag. */
export async function listOpenTags(
  db: Db,
  recipient: string,
  assetSymbol: string,
  assetContract: string | null,
): Promise<number[]> {
  const rows = await db
    .select({ tag: paymentIntents.tag })
    .from(paymentIntents)
    .where(
      and(
        eq(paymentIntents.recipient, recipient),
        eq(paymentIntents.assetSymbol, assetSymbol),
        assetContract === null
          ? isNull(paymentIntents.assetContract)
          : eq(paymentIntents.assetContract, assetContract),
        eq(paymentIntents.status, "pending"),
      ),
    );
  return rows.flatMap((r) => (r.tag === null ? [] : [r.tag]));
}

export async function insertIntent(db: Db, row: NewIntentRow): Promise<void> {
  await db.insert(paymentIntents).values(row);
}

export async function findIntent(db: Db, id: string): Promise<IntentRow | null> {
  const rows = await db.select().from(paymentIntents).where(eq(paymentIntents.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function markIntent(db: Db, id: string, status: IntentStatus): Promise<void> {
  await db.update(paymentIntents).set({ status }).where(eq(paymentIntents.id, id));
}

/** Inserts a tip once per (chain, tx hash). Returns true when a row was written. */
export async function insertTipIfAbsent(db: Db, row: NewTipRow): Promise<boolean> {
  const inserted = await db
    .insert(tips)
    .values(row)
    .onConflictDoNothing({ target: [tips.chain, tips.txHash] })
    .returning({ id: tips.id });
  return inserted.length > 0;
}
