CREATE TYPE "public"."chain" AS ENUM('ton', 'tron', 'base', 'polygon', 'arbitrum', 'solana');--> statement-breakpoint
CREATE TYPE "public"."intent_status" AS ENUM('pending', 'confirmed', 'expired', 'failed');--> statement-breakpoint
CREATE TABLE "payment_intents" (
	"id" text PRIMARY KEY NOT NULL,
	"venue_id" text NOT NULL,
	"staff_id" text NOT NULL,
	"chain" "chain" NOT NULL,
	"asset_symbol" text NOT NULL,
	"asset_contract" text,
	"decimals" integer NOT NULL,
	"recipient" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"exact_minor" bigint NOT NULL,
	"reference" text,
	"status" "intent_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff" (
	"id" text PRIMARY KEY NOT NULL,
	"venue_id" text NOT NULL,
	"telegram_id" bigint,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"role" text,
	"avatar_url" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tips" (
	"id" text PRIMARY KEY NOT NULL,
	"intent_id" text,
	"staff_id" text NOT NULL,
	"venue_id" text NOT NULL,
	"chain" "chain" NOT NULL,
	"asset_symbol" text NOT NULL,
	"decimals" integer NOT NULL,
	"amount_minor" bigint NOT NULL,
	"tx_hash" text NOT NULL,
	"sender" text,
	"unmatched" boolean DEFAULT false NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "venues" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"city" text,
	"default_chain" "chain" DEFAULT 'ton' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "venues_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "wallets" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"chain" "chain" NOT NULL,
	"address" text NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff" ADD CONSTRAINT "staff_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tips" ADD CONSTRAINT "tips_intent_id_payment_intents_id_fk" FOREIGN KEY ("intent_id") REFERENCES "public"."payment_intents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tips" ADD CONSTRAINT "tips_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tips" ADD CONSTRAINT "tips_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "intents_recipient_status_idx" ON "payment_intents" USING btree ("recipient","status");--> statement-breakpoint
CREATE INDEX "intents_expires_idx" ON "payment_intents" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_venue_slug_idx" ON "staff" USING btree ("venue_id","slug");--> statement-breakpoint
CREATE INDEX "staff_telegram_idx" ON "staff" USING btree ("telegram_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tips_chain_tx_idx" ON "tips" USING btree ("chain","tx_hash");--> statement-breakpoint
CREATE INDEX "tips_staff_confirmed_idx" ON "tips" USING btree ("staff_id","confirmed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_staff_chain_idx" ON "wallets" USING btree ("staff_id","chain");