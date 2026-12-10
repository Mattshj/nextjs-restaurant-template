CREATE TYPE "public"."outbox_email_kind" AS ENUM('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_reminder', 'account_verification', 'account_exists', 'password_reset');--> statement-breakpoint
ALTER TABLE "email_outbox" DROP CONSTRAINT "email_outbox_booking_kind";--> statement-breakpoint
ALTER TABLE "email_outbox" ALTER COLUMN "kind" SET DATA TYPE "public"."outbox_email_kind" USING "kind"::text::"public"."outbox_email_kind";--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN "reminder_emails" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN "default_party_size" smallint;--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN "favourite_location_id" text;--> statement-breakpoint
ALTER TABLE "guests" ADD CONSTRAINT "guests_favourite_location_id_locations_id_fk" FOREIGN KEY ("favourite_location_id") REFERENCES "public"."locations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_outbox_reminder_once" ON "email_outbox" USING btree ("booking_id",("details" ->> 'date'),("details" ->> 'time')) WHERE "email_outbox"."kind" = 'booking_reminder';--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_booking_kind" CHECK (("email_outbox"."kind" in ('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_reminder')) = ("email_outbox"."booking_id" is not null));--> statement-breakpoint
ALTER TABLE "guests" ADD CONSTRAINT "guests_default_party_size" CHECK ("guests"."default_party_size" is null or "guests"."default_party_size" between 1 and 12);