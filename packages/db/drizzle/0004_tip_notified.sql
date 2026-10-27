ALTER TABLE "tips" ADD COLUMN "notified_at" timestamp with time zone;--> statement-breakpoint
UPDATE "tips" SET "notified_at" = "confirmed_at" WHERE "notified_at" IS NULL;