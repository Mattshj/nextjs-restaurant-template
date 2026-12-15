ALTER TABLE "email_outbox" DROP CONSTRAINT "email_outbox_booking_kind";--> statement-breakpoint
ALTER TABLE "email_outbox" DROP CONSTRAINT "email_outbox_order_kind";--> statement-breakpoint
DROP INDEX "email_outbox_reminder_once";