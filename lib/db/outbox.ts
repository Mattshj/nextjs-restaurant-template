import {
  and,
  asc,
  eq,
  getTableColumns,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";

import type { Mailer } from "@/lib/email/mailer";
import {
  isAccountEmail,
  renderEmail,
  type QueuedEmail,
} from "@/lib/email/render";

import type { Database } from "./client";
import {
  emailOutbox,
  type AccountEmail,
  type BookingEmail,
  type EnquiryEmail,
  type OrderEmail,
  type OutboxEmail,
} from "./schema";
import type { Transaction } from "./seating";

/*
 * The email outbox: booking changes queue emails here, in their own
 * transaction, as do the account flow and private dining enquiries, and
 * the background worker (scripts/worker.mts) sends them.
 * Delivery is at least once: a worker can die after the provider accepted
 * an email but before it was marked sent, and the row is then sent again.
 * Each send carries the row's id as an idempotency key, so a provider
 * that honours one sends it once.
 */

/** Attempts before an email is given up on and marked `failed`. */
export const MAX_EMAIL_ATTEMPTS = 5;

/** How long a worker has to send what it claims before others may retry it. */
export const EMAIL_LEASE_SECONDS = 60;

/** Kept from a provider's error, so one huge message can't bloat the table. */
const LAST_ERROR_MAX = 500;

/**
 * How long to wait before attempt `attempts + 1`: 30 seconds, doubling
 * each time, at most an hour. Gives a provider's outage time to pass
 * without hammering it.
 */
export function retryDelaySeconds(attempts: number): number {
  return Math.min(30 * 2 ** Math.max(0, attempts - 1), 60 * 60);
}

/**
 * Queues an email about a booking. Call it inside the transaction that
 * changes the booking, so the two commit or roll back together.
 */
export async function enqueueBookingEmail(
  tx: Transaction | Database,
  email: BookingEmail & { bookingId: string; recipient: string },
): Promise<void> {
  await tx.insert(emailOutbox).values(email);
}

/**
 * Queues an email about a guest account: verifying an email address,
 * "you already have an account", or a password reset. The link it carries
 * stays in the row until the email is sent or given up on.
 */
export async function enqueueAccountEmail(
  db: Transaction | Database,
  email: AccountEmail & { recipient: string },
): Promise<void> {
  await db.insert(emailOutbox).values(email);
}

/**
 * Queues an email about a pickup order. Call it inside the transaction that
 * places or cancels the order, so the two commit or roll back together.
 */
export async function enqueueOrderEmail(
  tx: Transaction | Database,
  email: OrderEmail & { orderId: string; recipient: string },
): Promise<void> {
  await tx.insert(emailOutbox).values(email);
}

/**
 * Queues the email acknowledging a private dining enquiry. Call it inside
 * the transaction that saves the enquiry.
 */
export async function enqueueEnquiryEmail(
  tx: Transaction | Database,
  email: EnquiryEmail & { recipient: string },
): Promise<void> {
  await tx.insert(emailOutbox).values(email);
}

/**
 * What to change in a row's details once its email is sent or given up on:
 * an account email's link holds a live token, so it goes.
 */
function withoutLink(email: QueuedEmail) {
  return isAccountEmail(email)
    ? { details: { ...email.details, url: null } }
    : {};
}

/** What one pass of {@link sendDueEmails} did. */
export type OutboxPass = { sent: number; retrying: number; failed: number };

/**
 * Claims up to `limit` due emails, sends them and records the outcome. Safe
 * to run from several workers at once: `FOR UPDATE SKIP LOCKED` hands each
 * due row to one of them, and the lease keeps it theirs while they send.
 * A row whose worker died is due again once its lease has run out.
 */
export async function sendDueEmails(
  db: Database,
  mailer: Mailer,
  {
    siteUrl,
    limit = 10,
    now = () => new Date(),
  }: { siteUrl: URL; limit?: number; now?: () => Date },
): Promise<OutboxPass> {
  const claimedAt = now();
  // A CTE that takes row locks is run exactly once, so the update claims
  // exactly the rows it locked.
  const due = db.$with("due").as(
    db
      .select({ id: emailOutbox.id })
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.status, "pending"),
          lte(emailOutbox.nextAttemptAt, claimedAt),
          or(
            isNull(emailOutbox.lockedUntil),
            lte(emailOutbox.lockedUntil, claimedAt),
          ),
        ),
      )
      .orderBy(asc(emailOutbox.nextAttemptAt))
      .limit(limit)
      .for("update", { skipLocked: true }),
  );

  // The cast pairs each kind with its details and booking, as the
  // email_outbox_booking_kind check does in the database.
  const claimed = (await db
    .with(due)
    .update(emailOutbox)
    .set({
      lockedUntil: new Date(claimedAt.getTime() + EMAIL_LEASE_SECONDS * 1000),
      attempts: sql`${emailOutbox.attempts} + 1`,
    })
    .from(due)
    .where(eq(emailOutbox.id, due.id))
    .returning(getTableColumns(emailOutbox))) as OutboxEmail[];

  const pass: OutboxPass = { sent: 0, retrying: 0, failed: 0 };
  for (const email of claimed) {
    try {
      await mailer.send({
        to: email.recipient,
        idempotencyKey: email.id,
        ...renderEmail(email, siteUrl),
      });
      await db
        .update(emailOutbox)
        .set({
          status: "sent",
          sentAt: now(),
          lockedUntil: null,
          lastError: null,
          ...withoutLink(email),
        })
        .where(eq(emailOutbox.id, email.id));
      pass.sent++;
    } catch (error) {
      const lastError = String(
        error instanceof Error ? error.message : error,
      ).slice(0, LAST_ERROR_MAX);
      const giveUp = email.attempts >= MAX_EMAIL_ATTEMPTS;
      await db
        .update(emailOutbox)
        .set({
          status: giveUp ? "failed" : "pending",
          nextAttemptAt: new Date(
            now().getTime() + retryDelaySeconds(email.attempts) * 1000,
          ),
          lockedUntil: null,
          lastError,
          ...(giveUp ? withoutLink(email) : {}),
        })
        .where(eq(emailOutbox.id, email.id));
      if (giveUp) pass.failed++;
      else pass.retrying++;
    }
  }
  return pass;
}
