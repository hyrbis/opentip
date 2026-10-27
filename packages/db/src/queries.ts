import { and, asc, count, desc, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { getAdapter } from "@opentip/chains";
import { shortId, type ChainId, type IntentStatus, type PaymentIntent } from "@opentip/core";
import type { Db } from "./index";
import { paymentIntents, staff, tips, venues, wallets } from "./schema";

export type VenueRow = typeof venues.$inferSelect;
export type StaffRow = typeof staff.$inferSelect;
export type WalletRow = typeof wallets.$inferSelect;
export type IntentRow = typeof paymentIntents.$inferSelect;
export type NewIntentRow = typeof paymentIntents.$inferInsert;
export type NewTipRow = typeof tips.$inferInsert;
export type TipRow = typeof tips.$inferSelect;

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

/** Converts a stored intent into the domain object the adapters work with. */
export function toPaymentIntent(row: IntentRow): PaymentIntent {
  const asset = getAdapter(row.chain).assets.find(
    (a) => a.symbol === row.assetSymbol && (a.contract ?? null) === (row.assetContract ?? null),
  );
  if (!asset) throw new Error(`Unknown asset ${row.chain}/${row.assetSymbol}`);
  return {
    id: row.id,
    venueId: row.venueId,
    staffId: row.staffId,
    recipient: row.recipient,
    money: { asset, minor: row.amountMinor },
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    status: row.status,
    ...(row.tag !== null ? { tag: row.tag } : {}),
    ...(row.reference !== null ? { reference: row.reference } : {}),
    ...(row.feeMinor > 0n ? { feeMinor: row.feeMinor } : {}),
  };
}

/** All intents still waiting for a payment, oldest first. */
export async function listPendingIntents(db: Db): Promise<IntentRow[]> {
  return db
    .select()
    .from(paymentIntents)
    .where(eq(paymentIntents.status, "pending"))
    .orderBy(asc(paymentIntents.createdAt));
}

/** Marks pending intents past their deadline as expired. Returns how many rows changed. */
export async function expireIntents(db: Db, now: Date): Promise<number> {
  const rows = await db
    .update(paymentIntents)
    .set({ status: "expired" })
    .where(and(eq(paymentIntents.status, "pending"), lt(paymentIntents.expiresAt, now)))
    .returning({ id: paymentIntents.id });
  return rows.length;
}

/** Pending intents for one recipient. Caps abuse of the tag space (ADR 0008). */
export async function countOpenIntents(db: Db, recipient: string): Promise<number> {
  const rows = await db
    .select({ n: count() })
    .from(paymentIntents)
    .where(and(eq(paymentIntents.recipient, recipient), eq(paymentIntents.status, "pending")));
  return Number(rows[0]?.n ?? 0);
}

/** Writes the tip for a matched transfer and closes the intent. Idempotent per (chain, tx hash). */
export async function confirmIntent(
  db: Db,
  row: IntentRow,
  transfer: { txHash: string; amountMinor: bigint; sender?: string },
): Promise<boolean> {
  const inserted = await insertTipIfAbsent(db, {
    id: shortId(),
    intentId: row.id,
    staffId: row.staffId,
    venueId: row.venueId,
    chain: row.chain,
    assetSymbol: row.assetSymbol,
    decimals: row.decimals,
    amountMinor: transfer.amountMinor,
    txHash: transfer.txHash,
    sender: transfer.sender ?? null,
    unmatched: false,
  });
  await markIntent(db, row.id, "confirmed");
  return inserted;
}

/** Records a transfer that names an intent but arrived after it closed. */
export async function recordLateTip(
  db: Db,
  row: IntentRow,
  transfer: { txHash: string; amountMinor: bigint; sender?: string },
): Promise<boolean> {
  return insertTipIfAbsent(db, {
    id: shortId(),
    intentId: row.id,
    staffId: row.staffId,
    venueId: row.venueId,
    chain: row.chain,
    assetSymbol: row.assetSymbol,
    decimals: row.decimals,
    amountMinor: transfer.amountMinor,
    txHash: transfer.txHash,
    sender: transfer.sender ?? null,
    unmatched: true,
  });
}

/** Stores the service fee seen in the treasury for the tip of one intent. */
export async function recordFee(db: Db, intentId: string, feeMinor: bigint): Promise<boolean> {
  const rows = await db
    .update(tips)
    .set({ feeMinor })
    .where(and(eq(tips.intentId, intentId), eq(tips.feeMinor, 0n)))
    .returning({ id: tips.id });
  return rows.length > 0;
}

export interface StaffWithVenue {
  staff: StaffRow;
  venue: VenueRow;
}

/** Finds the staff member bound to a Telegram account. */
export async function findStaffByTelegramId(db: Db, telegramId: bigint): Promise<StaffWithVenue | null> {
  const rows = await db
    .select({ staff, venue: venues })
    .from(staff)
    .innerJoin(venues, eq(staff.venueId, venues.id))
    .where(eq(staff.telegramId, telegramId))
    .limit(1);
  return rows[0] ?? null;
}

/** Finds the staff member a venue invited with this code. */
export async function findStaffByInviteCode(db: Db, code: string): Promise<StaffWithVenue | null> {
  const rows = await db
    .select({ staff, venue: venues })
    .from(staff)
    .innerJoin(venues, eq(staff.venueId, venues.id))
    .where(eq(staff.inviteCode, code))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Binds a Telegram account to a staff row. Updates the avatar when given.
 * The venue owns the display name, so `displayName` is not written.
 */
export async function bindTelegram(
  db: Db,
  staffId: string,
  telegramId: bigint,
  profile: { displayName?: string; avatarUrl?: string },
): Promise<void> {
  await db
    .update(staff)
    .set({
      telegramId,
      ...(profile.avatarUrl !== undefined ? { avatarUrl: profile.avatarUrl } : {}),
    })
    .where(eq(staff.id, staffId));
}

/** Loads one staff member with the venue and all wallets. */
export async function findStaffById(
  db: Db,
  staffId: string,
): Promise<{ staff: StaffRow; venue: VenueRow; wallets: WalletRow[] } | null> {
  const rows = await db
    .select({ staff, venue: venues })
    .from(staff)
    .innerJoin(venues, eq(staff.venueId, venues.id))
    .where(eq(staff.id, staffId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const staffWallets = await db.select().from(wallets).where(eq(wallets.staffId, staffId));
  return { staff: row.staff, venue: row.venue, wallets: staffWallets };
}

/** Stores the proven wallet of a staff member. One wallet per chain replaces the old one. */
export async function upsertWallet(
  db: Db,
  row: { staffId: string; chain: ChainId; address: string; verifiedAt: Date },
): Promise<void> {
  await db
    .insert(wallets)
    .values({ id: shortId(), ...row })
    .onConflictDoUpdate({
      target: [wallets.staffId, wallets.chain],
      set: { address: row.address, verifiedAt: row.verifiedAt },
    });
}

export async function deleteWallet(db: Db, staffId: string, chain: ChainId): Promise<void> {
  await db.delete(wallets).where(and(eq(wallets.staffId, staffId), eq(wallets.chain, chain)));
}

/** Confirmed tips of one staff member, newest first. */
export async function listTipsForStaff(db: Db, staffId: string, limit = 50): Promise<TipRow[]> {
  return db.select().from(tips).where(eq(tips.staffId, staffId)).orderBy(desc(tips.confirmedAt)).limit(limit);
}

export interface TipToNotify {
  tip: TipRow;
  staff: StaffRow;
  venue: VenueRow;
}

/** Tips that wait for a Telegram message, oldest first. Staff without Telegram wait until they claim the profile. */
export async function listTipsToNotify(db: Db, limit = 50): Promise<TipToNotify[]> {
  return db
    .select({ tip: tips, staff, venue: venues })
    .from(tips)
    .innerJoin(staff, eq(tips.staffId, staff.id))
    .innerJoin(venues, eq(tips.venueId, venues.id))
    .where(and(isNull(tips.notifiedAt), isNotNull(staff.telegramId)))
    .orderBy(asc(tips.confirmedAt))
    .limit(limit);
}

/** Marks a tip as notified, so the worker does not send it again. */
export async function markTipNotified(db: Db, tipId: string, at: Date): Promise<void> {
  await db.update(tips).set({ notifiedAt: at }).where(eq(tips.id, tipId));
}
