ALTER TABLE "locations" ADD COLUMN "timezone" text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "seating_minutes" smallint DEFAULT 120 NOT NULL;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_seating_minutes_range" CHECK ("locations"."seating_minutes" between 30 and 240);