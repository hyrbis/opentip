import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const chainEnum = pgEnum("chain", ["ton", "tron", "base", "polygon", "arbitrum", "solana"]);
export const intentStatusEnum = pgEnum("intent_status", ["pending", "confirmed", "expired", "failed"]);
export const staffKindEnum = pgEnum("staff_kind", ["person", "team"]);

export const venues = pgTable(
  "venues",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    city: text("city"),
    defaultChain: chainEnum("default_chain").notNull().default("ton"),
    /** Telegram account that manages the venue. Set when the owner opens /claim/<code>. */
    ownerTelegramId: bigint("owner_telegram_id", { mode: "bigint" }),
    /** Code that lets a Telegram account claim the venue (ADR 0010). */
    claimCode: text("claim_code").unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("venues_owner_idx").on(t.ownerTelegramId)],
);

export const staff = pgTable(
  "staff",
  {
    id: text("id").primaryKey(),
    venueId: text("venue_id").notNull().references(() => venues.id, { onDelete: "cascade" }),
    telegramId: bigint("telegram_id", { mode: "bigint" }),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    role: text("role"),
    avatarUrl: text("avatar_url"),
    /** Code the venue hands to the staff member. Opening /join/<code> binds their Telegram account. */
    inviteCode: text("invite_code").unique(),
    active: boolean("active").notNull().default(true),
    /** A `team` row receives pool tips for the venue. One per venue. */
    kind: staffKindEnum("kind").notNull().default("person"),
    /** Weight of this person in the team pool. 0 removes the person from the pool. */
    poolShare: integer("pool_share").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("staff_venue_slug_idx").on(t.venueId, t.slug),
    index("staff_telegram_idx").on(t.telegramId),
  ],
);

export const wallets = pgTable(
  "wallets",
  {
    id: text("id").primaryKey(),
    staffId: text("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
    chain: chainEnum("chain").notNull(),
    address: text("address").notNull(),
    /** Set when the wallet proved ownership by signing a challenge. */
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wallets_staff_chain_idx").on(t.staffId, t.chain)],
);

export const paymentIntents = pgTable(
  "payment_intents",
  {
    id: text("id").primaryKey(), // 12-char base58, also used in the memo
    venueId: text("venue_id").notNull().references(() => venues.id),
    staffId: text("staff_id").notNull().references(() => staff.id),
    chain: chainEnum("chain").notNull(),
    assetSymbol: text("asset_symbol").notNull(),
    assetContract: text("asset_contract"),
    decimals: integer("decimals").notNull(),
    recipient: text("recipient").notNull(),
    /** Amount the guest chose, minor units. */
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    /** Exact amount the wallet sends (equals amountMinor on memo chains, tagged otherwise). */
    exactMinor: bigint("exact_minor", { mode: "bigint" }).notNull(),
    /** Solana Pay reference key; null on other chains. */
    reference: text("reference"),
    /** Amount tag (1..999) on chains without a memo; null otherwise. */
    tag: integer("tag"),
    /** Service fee the guest agreed to pay on top, minor units. 0 when switched off or unsupported. */
    feeMinor: bigint("fee_minor", { mode: "bigint" }).notNull().default(sql`0`),
    status: intentStatusEnum("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("intents_recipient_status_idx").on(t.recipient, t.status),
    index("intents_expires_idx").on(t.expiresAt),
  ],
);

export const tips = pgTable(
  "tips",
  {
    id: text("id").primaryKey(),
    intentId: text("intent_id").references(() => paymentIntents.id),
    staffId: text("staff_id").notNull().references(() => staff.id),
    venueId: text("venue_id").notNull().references(() => venues.id),
    chain: chainEnum("chain").notNull(),
    assetSymbol: text("asset_symbol").notNull(),
    decimals: integer("decimals").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    txHash: text("tx_hash").notNull(),
    sender: text("sender"),
    /** Service fee observed in the same transaction, minor units. */
    feeMinor: bigint("fee_minor", { mode: "bigint" }).notNull().default(sql`0`),
    /** True when a payment arrived without a matching intent (late or manual). */
    unmatched: boolean("unmatched").notNull().default(false),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set when the worker sent the Telegram message to the staff member, or gave up on it. */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("tips_chain_tx_idx").on(t.chain, t.txHash),
    index("tips_staff_confirmed_idx").on(t.staffId, t.confirmedAt),
  ],
);

export const reviews = pgTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    intentId: text("intent_id").notNull().unique().references(() => paymentIntents.id),
    venueId: text("venue_id").notNull().references(() => venues.id),
    staffId: text("staff_id").notNull().references(() => staff.id),
    /** 1..5 */
    rating: integer("rating").notNull(),
    /** Optional free text, max 500 characters, trimmed. */
    text: text("text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("reviews_venue_created_idx").on(t.venueId, t.createdAt), index("reviews_staff_idx").on(t.staffId)],
);

/** One member's share of a tip that went to the team pool. Ledger only, no transfer. */
export const poolShares = pgTable(
  "pool_shares",
  {
    id: text("id").primaryKey(),
    tipId: text("tip_id").notNull().references(() => tips.id, { onDelete: "cascade" }),
    staffId: text("staff_id").notNull().references(() => staff.id),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("pool_shares_tip_staff_idx").on(t.tipId, t.staffId),
    index("pool_shares_staff_idx").on(t.staffId),
  ],
);
