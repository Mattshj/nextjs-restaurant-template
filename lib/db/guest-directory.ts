import { sql, type SQL } from "drizzle-orm";

import {
  containsPattern,
  GUEST_DIRECTORY_PAGE_SIZE,
  PHONE_SEARCH_MIN_DIGITS,
  type GuestCursor,
} from "@/lib/crm/rules";
import type { GuestListing, LocationId } from "@/lib/types";

import type { Database } from "./client";

/**
 * How close a misspelt word must be to a word in a name or email, 0–1
 * (`word_similarity`): a little looser than pg_trgm's default, 0.6, so one
 * wrong letter in a short name still matches. Set for each search's
 * transaction only.
 */
export const NAME_MATCH_THRESHOLD = 0.5;

/** The sort key of a guest who has never been seated: last of all. */
const NEVER = "0001-01-01";

/**
 * The guest profile a booking reference belongs to, for the directory's
 * shortcut: a reference typed into the search goes straight to its guest.
 * Uses the reference's unique index, then the profile's email.
 *
 * @param reference - already parsed (`parseReference`): upper case, no `HW-`.
 * @returns `null` if no confirmed or cancelled booking has it.
 */
export async function findProfileIdByReference(
  db: Database,
  reference: string,
): Promise<string | null> {
  const rows = await db.execute<{ id: string }>(sql`
    select p.id
    from bookings b
    join guest_profiles p on p.email = lower(b.guest_email)
    where b.reference = ${reference}
      and b.status in ('confirmed', 'cancelled')
    limit 1`);
  return rows[0]?.id ?? null;
}

/**
 * A page of the staff directory: guests whose email, booking names or
 * booking phones match `query` (every guest without one), most recently
 * seated first, then by id.
 *
 * - Names and emails match a substring (`ILIKE`) or, for typos, a close
 *   word (`%>`, {@link NAME_MATCH_THRESHOLD}); phones match the query's
 *   digits once it has {@link PHONE_SEARCH_MIN_DIGITS}, ignoring spaces and
 *   punctuation on both sides. Each test is a separate branch of a `UNION`,
 *   so each can use its own pg_trgm GIN index (see `bookings` and
 *   `guestProfiles` in schema.ts).
 * - Keyset pagination on (last visit, id), never `OFFSET`: a page starts
 *   strictly after the cursor, so guests with the same last visit are
 *   neither skipped nor repeated, and new bookings don't shift later pages.
 *
 * @param now - for "next booking", which is each location's own clock.
 * @returns the page, and the cursor for the next one (`null` on the last).
 */
export async function listGuests(
  db: Database,
  {
    query = "",
    after = null,
    now = new Date(),
    limit = GUEST_DIRECTORY_PAGE_SIZE,
  }: {
    query?: string;
    after?: GuestCursor | null;
    now?: Date;
    limit?: number;
  } = {},
): Promise<{ guests: GuestListing[]; next: GuestCursor | null }> {
  const pattern = containsPattern(query);
  const digits = query.replace(/\D/g, "");
  const branches: SQL[] = [
    sql`select email from guest_profiles where email ilike ${pattern} or email %> ${query}`,
    sql`select lower(guest_email) from bookings where guest_email is not null and (guest_name ilike ${pattern} or guest_name %> ${query})`,
  ];
  if (digits.length >= PHONE_SEARCH_MIN_DIGITS) {
    branches.push(
      sql`select lower(guest_email) from bookings where guest_email is not null and regexp_replace(guest_phone, '[^0-9]', '', 'g') like ${containsPattern(digits)}`,
    );
  }
  const matching = query
    ? sql`and p.email in (${sql.join(branches, sql` union `)})`
    : sql``;
  const upcoming = sql`b.status = 'confirmed' and b.arrival is null and b.service_date + b.start_time > date_trunc('minute', ${now.toISOString()}::timestamptz at time zone l.timezone)`;
  const nextOrder = sql`order by b.service_date, b.start_time`;
  const startingAfter = after
    ? sql`where (sort_key, id) < (${after.lastVisit}::date, ${after.id}::uuid)`
    : sql``;

  const rows = await db.transaction(async (tx) => {
    // Only for this transaction: how close a typo must be.
    await tx.execute(
      sql`select set_config('pg_trgm.word_similarity_threshold', ${String(NAME_MATCH_THRESHOLD)}, true)`,
    );
    return tx.execute<{
      id: string;
      email: string;
      name: string | null;
      visits: number;
      no_shows: number;
      last_visit: string | null;
      sort_key: string;
      next_date: string | null;
      next_time: string | null;
      next_location: string | null;
      tags: GuestListing["tags"];
    }>(sql`
      with listed as (
        select
          p.id,
          p.email,
          (array_agg(b.guest_name order by b.confirmed_at desc nulls last, b.created_at desc))[1] as name,
          (count(*) filter (where b.arrival = 'seated'))::int as visits,
          (count(*) filter (where b.arrival = 'no_show'))::int as no_shows,
          (max(b.service_date) filter (where b.arrival = 'seated'))::text as last_visit,
          coalesce(max(b.service_date) filter (where b.arrival = 'seated'), ${NEVER}::date) as sort_key,
          (array_agg(b.service_date::text ${nextOrder}) filter (where ${upcoming}))[1] as next_date,
          (array_agg(to_char(b.start_time, 'HH24:MI') ${nextOrder}) filter (where ${upcoming}))[1] as next_time,
          (array_agg(b.location_id ${nextOrder}) filter (where ${upcoming}))[1] as next_location
        from guest_profiles p
        join bookings b
          on lower(b.guest_email) = p.email
          and b.status in ('confirmed', 'cancelled')
        join locations l on l.id = b.location_id
        where true ${matching}
        group by p.id, p.email
      )
      select
        id, email, name, visits, no_shows, last_visit, sort_key::text,
        next_date, next_time, next_location,
        -- The enum's order is the display order.
        array(
          select t.tag::text from guest_profile_tags t
          where t.profile_id = listed.id
          order by t.tag
        ) as tags
      from listed
      ${startingAfter}
      order by sort_key desc, id desc
      limit ${limit + 1}`);
  });

  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    guests: page.map((row) => ({
      id: row.id,
      name: row.name ?? "",
      email: row.email,
      visits: row.visits,
      noShows: row.no_shows,
      lastVisit: row.last_visit,
      tags: row.tags,
      nextBooking:
        row.next_date && row.next_time && row.next_location
          ? {
              locationId: row.next_location as LocationId,
              date: row.next_date,
              time: row.next_time,
            }
          : null,
    })),
    next:
      rows.length > limit && last
        ? { lastVisit: last.sort_key, id: last.id }
        : null,
  };
}
