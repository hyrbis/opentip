ALTER TABLE "venues" ADD COLUMN "owner_telegram_id" bigint;--> statement-breakpoint
ALTER TABLE "venues" ADD COLUMN "claim_code" text;--> statement-breakpoint
CREATE INDEX "venues_owner_idx" ON "venues" USING btree ("owner_telegram_id");--> statement-breakpoint
ALTER TABLE "venues" ADD CONSTRAINT "venues_claim_code_unique" UNIQUE("claim_code");