CREATE TYPE "public"."order_status" AS ENUM('placed', 'ready', 'collected', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."queued_email_kind" AS ENUM('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_reminder', 'account_verification', 'account_exists', 'password_reset', 'order_confirmed', 'order_cancelled');--> statement-breakpoint
CREATE TABLE "order_items" (
	"order_id" uuid NOT NULL,
	"menu_item_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" smallint NOT NULL,
	CONSTRAINT "order_items_order_id_menu_item_id_pk" PRIMARY KEY("order_id","menu_item_id"),
	CONSTRAINT "order_items_menu_item_id_length" CHECK (char_length("order_items"."menu_item_id") <= 100 and "order_items"."menu_item_id" ~ '[^[:space:]]'),
	CONSTRAINT "order_items_name_length" CHECK (char_length("order_items"."name") <= 100 and "order_items"."name" ~ '[^[:space:]]'),
	CONSTRAINT "order_items_quantity_range" CHECK ("order_items"."quantity" between 1 and 10)
);
--> statement-breakpoint
CREATE TABLE "order_moves" (
	"order_id" uuid NOT NULL,
	"status" "order_status" NOT NULL,
	"staff_id" uuid,
	"moved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_moves_order_id_status_pk" PRIMARY KEY("order_id","status"),
	CONSTRAINT "order_moves_not_placed" CHECK ("order_moves"."status" <> 'placed')
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" text NOT NULL,
	"reference" text NOT NULL,
	"pickup_date" date NOT NULL,
	"pickup_time" time NOT NULL,
	"status" "order_status" DEFAULT 'placed' NOT NULL,
	"guest_name" text NOT NULL,
	"guest_email" text NOT NULL,
	"guest_phone" text NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_reference_unique" UNIQUE("reference"),
	CONSTRAINT "orders_guest_name_length" CHECK (char_length("orders"."guest_name") <= 100 and "orders"."guest_name" ~ '[^[:space:]]'),
	CONSTRAINT "orders_guest_email_length" CHECK (char_length("orders"."guest_email") <= 254 and "orders"."guest_email" ~ '[^[:space:]]'),
	CONSTRAINT "orders_guest_phone_length" CHECK (char_length("orders"."guest_phone") <= 30 and "orders"."guest_phone" ~ '[^[:space:]]'),
	CONSTRAINT "orders_notes_length" CHECK ("orders"."notes" is null or (char_length("orders"."notes") <= 500 and "orders"."notes" ~ '[^[:space:]]'))
);
--> statement-breakpoint
ALTER TABLE "email_outbox" ALTER COLUMN "kind" SET DATA TYPE "public"."queued_email_kind" USING "kind"::text::"public"."queued_email_kind";--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "order_id" uuid;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_moves" ADD CONSTRAINT "order_moves_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_moves" ADD CONSTRAINT "order_moves_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_location_pickup_idx" ON "orders" USING btree ("location_id","pickup_date","pickup_time");--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_outbox_order_idx" ON "email_outbox" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "email_outbox_reminder_once" ON "email_outbox" USING btree ("booking_id",("details" ->> 'date'),("details" ->> 'time')) WHERE "email_outbox"."kind" = 'booking_reminder';--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_booking_kind" CHECK (("email_outbox"."kind" in ('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_reminder')) = ("email_outbox"."booking_id" is not null));--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_order_kind" CHECK (("email_outbox"."kind" in ('order_confirmed', 'order_cancelled')) = ("email_outbox"."order_id" is not null));