CREATE TYPE "public"."booking_actor" AS ENUM('guest', 'staff');--> statement-breakpoint
CREATE TYPE "public"."booking_event_kind" AS ENUM('confirmed', 'changed', 'cancelled', 'walk_in', 'seated', 'no_show', 'arrival_undone');--> statement-breakpoint
CREATE TABLE "booking_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "booking_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"booking_id" uuid NOT NULL,
	"kind" "booking_event_kind" NOT NULL,
	"actor" "booking_actor" NOT NULL,
	"staff_id" uuid,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_events_staff_actor" CHECK ("booking_events"."staff_id" is null or "booking_events"."actor" = 'staff'),
	CONSTRAINT "booking_events_staff_kinds" CHECK ("booking_events"."kind" not in ('walk_in', 'seated', 'no_show', 'arrival_undone') or "booking_events"."actor" = 'staff'),
	CONSTRAINT "booking_events_changed_details" CHECK ("booking_events"."kind" <> 'changed' or ("booking_events"."details" ?& array['from', 'to'] and jsonb_typeof("booking_events"."details" -> 'from') = 'object' and jsonb_typeof("booking_events"."details" -> 'to') = 'object' and ("booking_events"."details" -> 'from') ?& array['date', 'time', 'partySize'] and ("booking_events"."details" -> 'to') ?& array['date', 'time', 'partySize']))
);
--> statement-breakpoint
ALTER TABLE "booking_events" ADD CONSTRAINT "booking_events_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_events" ADD CONSTRAINT "booking_events_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_events_booking_idx" ON "booking_events" USING btree ("booking_id","created_at");