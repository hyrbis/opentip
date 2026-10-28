import { and, asc, avg, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { getAdapter } from "@opentip/chains";
import { computeSplit, shortId, type ChainId, type IntentStatus, type PaymentIntent } from "@opentip/core";
import type { Db } from "./index";
import { paymentIntents, poolShares, reviews, staff, tips, venues, wallets } from "./schema";

export type VenueRow = typeof venues.$inferSelect;
export type StaffRow = typeof staff.$inferSelect;
export type WalletRow = typeof wallets.$inferSelect;
export type IntentRow = typeof paymentIntents.$inferSelect;
export type NewIntentRow = typeof paymentIntents.$inferInsert;
export type NewTipRow = typeof tips.$inferInsert;
export type TipRow = typeof tips.$inferSelect;
export type ReviewRow = typeof reviews.$inferSelect;
export type PoolShareRow = typeof poolShares.$inferSelect;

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

/** Inserts a tip once per (chain, tx hash). Returns the new tip id, or null when the row already existed. */
export async function insertTipIfAbsent(db: Db, row: NewTipRow): Promise<string | null> {
  const inserted = await db
    .insert(tips)
    .values(row)
    .onConflictDoNothing({ target: [tips.chain, tips.txHash] })
    .returning({ id: tips.id });
  return inserted[0]?.id ?? null;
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
  const tipId = await insertTipIfAbsent(db, {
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
  if (tipId !== null) {
    await recordPoolShares(db, { tipId, staffId: row.staffId, venueId: row.venueId, amountMinor: transfer.amountMinor });
  }
  await markIntent(db, row.id, "confirmed");
  return tipId !== null;
}

/** Records a transfer that names an intent but arrived after it closed. */
export async function recordLateTip(
  db: Db,
  row: IntentRow,
  transfer: { txHash: string; amountMinor: bigint; sender?: string },
): Promise<boolean> {
  const tipId = await insertTipIfAbsent(db, {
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
  if (tipId === null) return false;
  await recordPoolShares(db, { tipId, staffId: row.staffId, venueId: row.venueId, amountMinor: transfer.amountMinor });
  return true;
}

/**
 * Writes the members' shares of a tip that went to the team row.
 * Does nothing for a person, or when the pool has no members.
 * Splits the tip amount only. The fee is never split.
 */
export async function recordPoolShares(
  db: Db,
  tip: { tipId: string; staffId: string; venueId: string; amountMinor: bigint },
): Promise<void> {
  const rows = await db.select({ kind: staff.kind }).from(staff).where(eq(staff.id, tip.staffId)).limit(1);
  if (rows[0]?.kind !== "team") return;
  const members = await listPoolMembers(db, tip.venueId);
  if (members.length === 0) return;
  const split = computeSplit(
    tip.amountMinor,
    members.map((m) => ({ staffId: m.id, weight: m.poolShare })),
  );
  await db
    .insert(poolShares)
    .values(split.map((s) => ({ id: shortId(), tipId: tip.tipId, staffId: s.staffId, amountMinor: s.minor })))
    .onConflictDoNothing({ target: [poolShares.tipId, poolShares.staffId] });
}

/** Active people of a venue with a positive pool weight, oldest first. */
export async function listPoolMembers(db: Db, venueId: string): Promise<StaffRow[]> {
  return db
    .select()
    .from(staff)
    .where(
      and(eq(staff.venueId, venueId), eq(staff.kind, "person"), eq(staff.active, true), gt(staff.poolShare, 0)),
    )
    .orderBy(asc(staff.createdAt));
}

/** The team row of a venue, or null when the venue has no team pool. */
export async function findTeamForVenue(db: Db, venueId: string): Promise<StaffRow | null> {
  const rows = await db
    .select()
    .from(staff)
    .where(and(eq(staff.venueId, venueId), eq(staff.kind, "team")))
    .limit(1);
  return rows[0] ?? null;
}

/** Adds the team row to a venue. The caller checks `findTeamForVenue` first. */
export async function createTeam(db: Db, venueId: string): Promise<StaffRow> {
  const inserted = await db
    .insert(staff)
    .values({
      id: shortId(),
      venueId,
      slug: "team",
      displayName: "Whole team",
      role: null,
      kind: "team",
      inviteCode: null,
      poolShare: 0,
    })
    .returning();
  const created = inserted[0];
  if (!created) throw new Error("Team insert returned no row");
  return created;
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

/** Finds the venue that this claim code belongs to. */
export async function findVenueByClaimCode(db: Db, code: string): Promise<VenueRow | null> {
  const rows = await db.select().from(venues).where(eq(venues.claimCode, code)).limit(1);
  return rows[0] ?? null;
}

/** Makes a Telegram account the owner of a venue. */
export async function bindVenueOwner(db: Db, venueId: string, telegramId: bigint): Promise<void> {
  await db.update(venues).set({ ownerTelegramId: telegramId }).where(eq(venues.id, venueId));
}

/** Venues that a Telegram account owns, by name. */
export async function listVenuesByOwner(db: Db, telegramId: bigint): Promise<VenueRow[]> {
  return db.select().from(venues).where(eq(venues.ownerTelegramId, telegramId)).orderBy(asc(venues.name));
}

/** Finds a venue by slug only when this Telegram account owns it. */
export async function findVenueForOwner(db: Db, slug: string, telegramId: bigint): Promise<VenueRow | null> {
  const rows = await db
    .select()
    .from(venues)
    .where(and(eq(venues.slug, slug), eq(venues.ownerTelegramId, telegramId)))
    .limit(1);
  return rows[0] ?? null;
}

export interface StaffWithWallets {
  staff: StaffRow;
  wallets: WalletRow[];
}

/** All staff of a venue with their wallets, oldest first. Uses two queries. */
export async function listStaffForVenue(db: Db, venueId: string): Promise<StaffWithWallets[]> {
  const people = await db.select().from(staff).where(eq(staff.venueId, venueId)).orderBy(asc(staff.createdAt));
  if (people.length === 0) return [];
  const rows = await db
    .select()
    .from(wallets)
    .where(inArray(wallets.staffId, people.map((p) => p.id)));
  const byStaff = new Map<string, WalletRow[]>();
  for (const row of rows) {
    const list = byStaff.get(row.staffId);
    if (list) list.push(row);
    else byStaff.set(row.staffId, [row]);
  }
  return people.map((p) => ({ staff: p, wallets: byStaff.get(p.id) ?? [] }));
}

/** Adds a staff member to a venue. */
export async function createStaff(
  db: Db,
  row: { venueId: string; slug: string; displayName: string; role: string | null; inviteCode: string },
): Promise<StaffRow> {
  const inserted = await db.insert(staff).values({ id: shortId(), ...row }).returning();
  const created = inserted[0];
  if (!created) throw new Error("Staff insert returned no row");
  return created;
}

export async function staffSlugExists(db: Db, venueId: string, slug: string): Promise<boolean> {
  const rows = await db
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.venueId, venueId), eq(staff.slug, slug)))
    .limit(1);
  return rows.length > 0;
}

/** Writes only the given fields of a staff row. */
export async function updateStaff(
  db: Db,
  staffId: string,
  patch: { active?: boolean; role?: string | null; displayName?: string; inviteCode?: string; poolShare?: number },
): Promise<void> {
  const set = {
    ...(patch.active !== undefined ? { active: patch.active } : {}),
    ...(patch.role !== undefined ? { role: patch.role } : {}),
    ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
    ...(patch.inviteCode !== undefined ? { inviteCode: patch.inviteCode } : {}),
    ...(patch.poolShare !== undefined ? { poolShare: patch.poolShare } : {}),
  };
  if (Object.keys(set).length === 0) return;
  await db.update(staff).set(set).where(eq(staff.id, staffId));
}

/** Finds a staff member only when the row belongs to this venue. */
export async function findStaffInVenue(db: Db, venueId: string, staffId: string): Promise<StaffRow | null> {
  const rows = await db
    .select()
    .from(staff)
    .where(and(eq(staff.venueId, venueId), eq(staff.id, staffId)))
    .limit(1);
  return rows[0] ?? null;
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

export interface TipWithReview {
  tip: TipRow;
  review: { rating: number; text: string | null } | null;
}

/** Confirmed tips of one staff member with the guest review, newest first. */
export async function listTipsForStaff(db: Db, staffId: string, limit = 50): Promise<TipWithReview[]> {
  const rows = await db
    .select({ tip: tips, rating: reviews.rating, text: reviews.text })
    .from(tips)
    .leftJoin(reviews, eq(reviews.intentId, tips.intentId))
    .where(eq(tips.staffId, staffId))
    .orderBy(desc(tips.confirmedAt))
    .limit(limit);
  return rows.map((r) => ({ tip: r.tip, review: r.rating === null ? null : { rating: r.rating, text: r.text } }));
}

export interface PoolShareWithTip {
  share: PoolShareRow;
  tip: TipRow;
}

/** Pool shares of one staff member with the tip, newest first. */
export async function listPoolSharesForStaff(db: Db, staffId: string, limit = 50): Promise<PoolShareWithTip[]> {
  return db
    .select({ share: poolShares, tip: tips })
    .from(poolShares)
    .innerJoin(tips, eq(poolShares.tipId, tips.id))
    .where(eq(poolShares.staffId, staffId))
    .orderBy(desc(tips.confirmedAt))
    .limit(limit);
}

/** Stores the review of one intent. Returns true when a row was written, false when one exists. */
export async function insertReviewIfAbsent(
  db: Db,
  row: { id: string; intentId: string; venueId: string; staffId: string; rating: number; text: string | null },
): Promise<boolean> {
  const inserted = await db
    .insert(reviews)
    .values(row)
    .onConflictDoNothing({ target: reviews.intentId })
    .returning({ id: reviews.id });
  return inserted.length > 0;
}

export interface ReviewWithStaff {
  review: ReviewRow;
  staffName: string;
}

/** Latest reviews of a venue with the staff name, newest first. */
export async function listRecentReviews(db: Db, venueId: string, limit = 10): Promise<ReviewWithStaff[]> {
  return db
    .select({ review: reviews, staffName: staff.displayName })
    .from(reviews)
    .innerJoin(staff, eq(reviews.staffId, staff.id))
    .where(eq(reviews.venueId, venueId))
    .orderBy(desc(reviews.createdAt))
    .limit(limit);
}

/** Review count and average rating of a venue since a date. The average has one decimal. */
export async function reviewStats(
  db: Db,
  venueId: string,
  since: Date,
): Promise<{ count: number; average: number | null }> {
  const rows = await db
    .select({ n: count(), avg: avg(reviews.rating) })
    .from(reviews)
    .where(and(eq(reviews.venueId, venueId), gte(reviews.createdAt, since)));
  const n = Number(rows[0]?.n ?? 0);
  const raw = rows[0]?.avg;
  if (n === 0 || raw === null || raw === undefined) return { count: n, average: null };
  return { count: n, average: Math.round(Number(raw) * 10) / 10 };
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
