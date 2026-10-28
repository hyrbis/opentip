CREATE TYPE "public"."staff_kind" AS ENUM('person', 'team');--> statement-breakpoint
CREATE TABLE "pool_shares" (
	"id" text PRIMARY KEY NOT NULL,
	"tip_id" text NOT NULL,
	"staff_id" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "kind" "staff_kind" DEFAULT 'person' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "pool_share" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "pool_shares" ADD CONSTRAINT "pool_shares_tip_id_tips_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pool_shares" ADD CONSTRAINT "pool_shares_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pool_shares_tip_staff_idx" ON "pool_shares" USING btree ("tip_id","staff_id");--> statement-breakpoint
CREATE INDEX "pool_shares_staff_idx" ON "pool_shares" USING btree ("staff_id");