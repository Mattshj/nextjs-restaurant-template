CREATE TYPE "public"."email_message_kind" AS ENUM('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_reminder', 'account_verification', 'account_exists', 'password_reset', 'order_confirmed', 'order_cancelled', 'enquiry_received');--> statement-breakpoint
CREATE TYPE "public"."enquiry_status" AS ENUM('new', 'contacted', 'confirmed', 'closed');--> statement-breakpoint
CREATE TABLE "enquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guest_name" text NOT NULL,
	"guest_email" text NOT NULL,
	"guest_phone" text,
	"location_id" text NOT NULL,
	"event_date" date NOT NULL,
	"party_size" smallint NOT NULL,
	"budget" text,
	"occasion" text,
	"message" text,
	"status" "enquiry_status" DEFAULT 'new' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiries_guest_name" CHECK (char_length("enquiries"."guest_name") <= 100 and "enquiries"."guest_name" ~ '[^[:space:]]'),
	CONSTRAINT "enquiries_guest_email" CHECK (char_length("enquiries"."guest_email") <= 254 and "enquiries"."guest_email" ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
	CONSTRAINT "enquiries_guest_phone" CHECK ("enquiries"."guest_phone" is null or (char_length("enquiries"."guest_phone") <= 30 and "enquiries"."guest_phone" ~ '[0-9]')),
	CONSTRAINT "enquiries_party_size_range" CHECK ("enquiries"."party_size" between 2 and 999),
	CONSTRAINT "enquiries_event_date_range" CHECK ("enquiries"."event_date" between ("enquiries"."created_at" at time zone 'UTC')::date - 1 and ("enquiries"."created_at" at time zone 'UTC')::date + 731),
	CONSTRAINT "enquiries_budget" CHECK ("enquiries"."budget" is null or (char_length("enquiries"."budget") <= 100 and "enquiries"."budget" ~ '[^[:space:]]')),
	CONSTRAINT "enquiries_occasion" CHECK ("enquiries"."occasion" is null or (char_length("enquiries"."occasion") <= 100 and "enquiries"."occasion" ~ '[^[:space:]]')),
	CONSTRAINT "enquiries_message" CHECK ("enquiries"."message" is null or (char_length("enquiries"."message") <= 1000 and "enquiries"."message" ~ '[^[:space:]]'))
);
--> statement-breakpoint
CREATE TABLE "enquiry_status_changes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "enquiry_status_changes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"enquiry_id" uuid NOT NULL,
	"from_status" "enquiry_status" NOT NULL,
	"to_status" "enquiry_status" NOT NULL,
	"staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiry_status_changes_differ" CHECK ("enquiry_status_changes"."from_status" <> "enquiry_status_changes"."to_status")
);
--> statement-breakpoint
ALTER TABLE "email_outbox" ALTER COLUMN "kind" SET DATA TYPE "public"."email_message_kind" USING "kind"::text::"public"."email_message_kind";--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_status_changes" ADD CONSTRAINT "enquiry_status_changes_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_status_changes" ADD CONSTRAINT "enquiry_status_changes_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "enquiries_status_created_idx" ON "enquiries" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "enquiry_status_changes_enquiry_idx" ON "enquiry_status_changes" USING btree ("enquiry_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "email_outbox_reminder_once" ON "email_outbox" USING btree ("booking_id",("details" ->> 'date'),("details" ->> 'time')) WHERE "email_outbox"."kind" = 'booking_reminder';--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_booking_kind" CHECK (("email_outbox"."kind" in ('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_reminder')) = ("email_outbox"."booking_id" is not null));--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_order_kind" CHECK (("email_outbox"."kind" in ('order_confirmed', 'order_cancelled')) = ("email_outbox"."order_id" is not null));