ALTER TABLE "staff" ADD COLUMN "invite_code" text;--> statement-breakpoint
ALTER TABLE "staff" ADD CONSTRAINT "staff_invite_code_unique" UNIQUE("invite_code");