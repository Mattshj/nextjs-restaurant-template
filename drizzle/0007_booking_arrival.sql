CREATE TYPE "public"."booking_arrival" AS ENUM('seated', 'no_show');--> statement-breakpoint
CREATE TYPE "public"."booking_source" AS ENUM('online', 'walk_in');--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "arrival" "booking_arrival";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "arrival_marked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "source" "booking_source" DEFAULT 'online' NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_arrival_confirmed" CHECK ("bookings"."arrival" is null or "bookings"."status" = 'confirmed');--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_arrival_marked_at" CHECK (("bookings"."arrival" is null) = ("bookings"."arrival_marked_at" is null));