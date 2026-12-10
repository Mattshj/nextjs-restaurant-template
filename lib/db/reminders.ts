import { sql } from "drizzle-orm";

import type { Database } from "./client";

/*
 * Reminder emails: the worker queues one for each confirmed booking that
 * starts within the next day, and sends it like any other outbox email.
 */

/** How far ahead a booking is reminded: within a day of its start. */
export const REMINDER_WINDOW_HOURS = 24;

/**
 * Bookings made or confirmed this recently aren't reminded: the
 * confirmation the guest just got says the same.
 */
export const REMINDER_MIN_NOTICE_HOURS = 6;

/**
 * Queues a `booking_reminder` email for every confirmed booking that
 * starts in the next {@link REMINDER_WINDOW_HOURS} hours, in its
 * location's timezone, unless:
 * - it was confirmed less than {@link REMINDER_MIN_NOTICE_HOURS} ago;
 * - the party has already arrived (or was marked a no-show);
 * - its email belongs to a guest account, confirmed, that turned
 *   reminders off. An unconfirmed account's choice doesn't count, or
 *   anyone could sign up with someone else's email and silence them.
 *
 * Idempotent and safe to run from several workers at once: the
 * `email_outbox_reminder_once` unique index allows one reminder per
 * booking and time, and conflicts are skipped. A booking moved to a new
 * time is reminded again for that time.
 *
 * @returns how many reminders were queued.
 */
export async function queueDueReminders(
  db: Database,
  { now = new Date() }: { now?: Date } = {},
): Promise<number> {
  const from = now.toISOString();
  const queued = await db.execute(sql`
    insert into email_outbox (kind, booking_id, recipient, details, next_attempt_at)
    select
      'booking_reminder',
      b.id,
      b.guest_email,
      jsonb_build_object(
        'reference', b.reference,
        'guestName', b.guest_name,
        'locationId', b.location_id,
        'date', to_char(b.service_date, 'YYYY-MM-DD'),
        'time', to_char(b.start_time, 'HH24:MI'),
        'partySize', b.party_size
      ),
      ${from}::timestamptz
    from bookings b
    join locations l on l.id = b.location_id
    left join guests g on g.email = lower(b.guest_email) and g.email_verified
    where b.status = 'confirmed'
      and b.arrival is null
      and b.guest_email is not null
      and b.confirmed_at <= ${from}::timestamptz - make_interval(hours => ${REMINDER_MIN_NOTICE_HOURS})
      and ((b.service_date + b.start_time) at time zone l.timezone)
        between ${from}::timestamptz
        and ${from}::timestamptz + make_interval(hours => ${REMINDER_WINDOW_HOURS})
      and coalesce(g.reminder_emails, true)
    on conflict do nothing
    returning id
  `);
  return queued.length;
}
