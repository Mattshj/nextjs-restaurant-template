import { eq, sql, TransactionRollbackError, type SQL } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { GuestCursor } from "@/lib/crm/rules";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { findProfileIdByReference, listGuests } from "./guest-directory";
import {
  bookings,
  diningTables,
  guestProfiles,
  guestProfileTags,
  locations,
} from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

/** Noon on Friday 4 December 2026 in Toronto. */
const NOW = new Date("2026-12-04T17:00:00Z");

let tableId: string;
let slot = 0;

/**
 * A booking at Downtown (Toronto). Each one gets its own hour or day
 * unless `date` and `time` are given, so none overlap on the table.
 */
async function book({
  email,
  name = "Alex Doe",
  phone = null,
  date,
  time,
  status = "confirmed",
  arrival = null,
  reference = `R${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
}: {
  email: string;
  name?: string;
  phone?: string | null;
  date?: string;
  time?: string;
  status?: "confirmed" | "cancelled";
  arrival?: "seated" | "no_show" | null;
  reference?: string;
}): Promise<void> {
  const n = slot++;
  const serviceDate =
    date ?? new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
  const hour = time ? Number(time.slice(0, 2)) : 10 + (n % 10);
  const confirmedAt = new Date(Date.UTC(2026, 0, 1, 0, n));
  await db.insert(bookings).values({
    locationId: "downtown",
    tableId,
    serviceDate,
    startTime: time ?? `${hour}:00`,
    endTime: `${hour + 1}:00`,
    partySize: 2,
    status,
    reference,
    guestName: name,
    guestEmail: email,
    guestPhone: phone,
    confirmedAt,
    cancelledAt: status === "cancelled" ? confirmedAt : null,
    arrival,
    arrivalMarkedAt: arrival ? confirmedAt : null,
  });
}

async function profileId(email: string): Promise<string> {
  const [row] = await db
    .select({ id: guestProfiles.id })
    .from(guestProfiles)
    .where(eq(guestProfiles.email, email));
  return row.id;
}

/** The emails a search lists, in order, from its first page. */
async function search(query: string): Promise<string[]> {
  const { guests } = await listGuests(db, { query, now: NOW });
  return guests.map((guest) => guest.email);
}

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
  await db
    .update(locations)
    .set({ timezone: "America/Toronto" })
    .where(eq(locations.id, "downtown"));
  [{ id: tableId }] = await db
    .select({ id: diningTables.id })
    .from(diningTables)
    .where(eq(diningTables.locationId, "downtown"))
    .limit(1);
});

beforeEach(async () => {
  await db.delete(bookings);
  await db.delete(guestProfiles);
  slot = 0;
});

afterAll(async () => {
  await close();
});

describe("listGuests", () => {
  it("lists each guest with their counts, last visit, next booking and tags", async () => {
    const email = "robin@example.com";
    await book({
      email,
      name: "Rob Ash",
      date: "2026-10-02",
      arrival: "seated",
    });
    await book({ email, date: "2026-11-06", arrival: "seated" });
    await book({ email, date: "2026-11-13", arrival: "no_show" });
    await book({ email, date: "2026-11-20", status: "cancelled" });
    // Earlier today, so it has started: not their next booking.
    await book({ email, date: "2026-12-04", time: "11:00" });
    await book({ email, date: "2026-12-04", time: "19:00", name: "Robin Ash" });
    await book({ email, date: "2026-12-11", time: "18:00", name: "Robin Ash" });
    await db.insert(guestProfileTags).values([
      { profileId: await profileId(email), tag: "regular" },
      { profileId: await profileId(email), tag: "vip" },
    ]);

    const { guests, next } = await listGuests(db, { now: NOW });

    expect(next).toBeNull();
    expect(guests).toEqual([
      {
        id: await profileId(email),
        // The latest booking's name.
        name: "Robin Ash",
        email,
        visits: 2,
        noShows: 1,
        lastVisit: "2026-11-06",
        // The enum's order.
        tags: ["vip", "regular"],
        nextBooking: {
          locationId: "downtown",
          date: "2026-12-04",
          time: "19:00",
        },
      },
    ]);
  });

  it("puts the most recently seated first, and guests who never came last", async () => {
    await book({ email: "never@example.com" });
    await book({
      email: "old@example.com",
      date: "2026-03-01",
      arrival: "seated",
    });
    await book({
      email: "new@example.com",
      date: "2026-11-01",
      arrival: "seated",
    });

    expect(await search("")).toEqual([
      "new@example.com",
      "old@example.com",
      "never@example.com",
    ]);
    const { guests } = await listGuests(db, { now: NOW });
    expect(guests[2]).toMatchObject({ lastVisit: null, nextBooking: null });
  });

  it("finds part of a name or an email, in any case", async () => {
    await book({ email: "robin@example.com", name: "Robin Ash" });
    await book({ email: "sam@sample.org", name: "Sam Lee" });

    expect(await search("ROBI")).toEqual(["robin@example.com"]);
    expect(await search("sh")).toEqual(["robin@example.com"]);
    expect(await search("SAMPLE.ORG")).toEqual(["sam@sample.org"]);
  });

  it("finds a name with a typo in it (trigram word similarity)", async () => {
    await book({ email: "jon@example.com", name: "Jonathan Park" });
    await book({ email: "kim@example.com", name: "Kim Ode" });

    expect(await search("Jonathon")).toEqual(["jon@example.com"]);
    expect(await search("jonathon park")).toEqual(["jon@example.com"]);
    expect(await search("Zebedee")).toEqual([]);
  });

  it("finds any name a guest has booked under, listing them once", async () => {
    await book({ email: "ash@example.com", name: "Robin Ash" });
    await book({ email: "ash@example.com", name: "R. Ash" });
    await book({ email: "ash@example.com", name: "Robin Ash" });

    const { guests } = await listGuests(db, { query: "robin", now: NOW });
    expect(guests).toHaveLength(1);
    expect(guests[0].name).toBe("Robin Ash");
  });

  it("finds a phone number by its digits, whatever the punctuation", async () => {
    await book({ email: "a@example.com", phone: "(416) 555-0123" });
    await book({ email: "b@example.com", phone: "+1 647 555 9876" });

    expect(await search("555 0123")).toEqual(["a@example.com"]);
    expect(await search("416-555")).toEqual(["a@example.com"]);
    expect(await search("9876")).toEqual(["b@example.com"]);
    // Too few digits to search phones with.
    expect(await search("55")).toEqual([]);
  });

  it("matches % and _ as themselves", async () => {
    await book({ email: "a_b@example.com", name: "Alex Doe" });
    await book({ email: "axb@example.com", name: "Alex Doe" });

    expect(await search("a_b")).toEqual(["a_b@example.com"]);
    expect(await search("%")).toEqual([]);
  });

  it("leaves out bookings that were never confirmed", async () => {
    await book({ email: "held@example.com", name: "Held Guest" });
    await db
      .update(bookings)
      .set({
        status: "held",
        holdExpiresAt: new Date("2026-12-04T17:10:00Z"),
        reference: null,
        confirmedAt: null,
      })
      .where(eq(bookings.guestEmail, "held@example.com"));

    expect(await search("")).toEqual([]);
  });

  it("pages by last visit then id, never skipping or repeating guests with the same last visit", async () => {
    const emails = Array.from({ length: 7 }, (_, i) => `g${i}@example.com`);
    for (const [i, email] of emails.entries()) {
      // Five seated on the same day, two who never came.
      await book(
        i < 5
          ? {
              email,
              date: "2026-11-01",
              time: `${10 + i}:00`,
              arrival: "seated",
            }
          : { email },
      );
    }

    const seen: string[] = [];
    let after: GuestCursor | null = null;
    let pages = 0;
    do {
      const page: Awaited<ReturnType<typeof listGuests>> = await listGuests(
        db,
        { after, limit: 2, now: NOW },
      );
      seen.push(...page.guests.map((guest) => guest.email));
      after = page.next;
      pages += 1;
      // A guest seated after the first page doesn't shift later pages.
      if (pages === 1) {
        await book({
          email: "late@example.com",
          date: "2026-12-01",
          arrival: "seated",
        });
      }
    } while (after && pages < 10);

    expect(pages).toBe(4);
    expect(seen).toHaveLength(7);
    expect(new Set(seen)).toEqual(new Set(emails));

    const ids = await Promise.all(seen.map(profileId));
    const visited = ids.slice(0, 5);
    expect(visited).toEqual([...visited].sort().reverse());
    expect(seen.slice(5).sort()).toEqual(["g5@example.com", "g6@example.com"]);
  });
});

describe("findProfileIdByReference", () => {
  it("finds the guest a confirmed or cancelled booking belongs to", async () => {
    await book({ email: "Robin@Example.com", reference: "7K3Q9P" });
    await book({
      email: "sam@example.com",
      reference: "4MZ8XC",
      status: "cancelled",
    });

    expect(await findProfileIdByReference(db, "7K3Q9P")).toBe(
      await profileId("robin@example.com"),
    );
    expect(await findProfileIdByReference(db, "4MZ8XC")).toBe(
      await profileId("sam@example.com"),
    );
    expect(await findProfileIdByReference(db, "AAAAAA")).toBeNull();
  });
});

describe("guest search indexes", () => {
  /**
   * The plan for a query on `table` if its only indexes were the trigram
   * ones and sequential scans were priced out: it uses a trigram index if
   * one can answer the query. Asks whether the index can be used, not
   * whether the planner would pick it on these few rows: with other
   * indexes it may scan one in full instead. Everything is rolled back.
   */
  async function plan(
    table: "bookings" | "guest_profiles",
    query: SQL,
  ): Promise<string> {
    let text = "";
    try {
      await db.transaction(async (tx) => {
        const others = await tx.execute<{ name: string; owned: boolean }>(sql`
          select i.indexname as name,
            exists (select 1 from pg_constraint c where c.conname = i.indexname) as owned
          from pg_indexes i
          where i.schemaname = 'public' and i.tablename = ${table}
            and i.indexname not like '%trgm_idx'`);
        for (const { name, owned } of others) {
          await tx.execute(
            owned
              ? sql`alter table ${sql.identifier(table)} drop constraint ${sql.identifier(name)} cascade`
              : sql`drop index ${sql.identifier(name)}`,
          );
        }
        await tx.execute(sql`set local enable_seqscan = off`);
        const rows = await tx.execute<{ "QUERY PLAN": string }>(
          sql`explain ${query}`,
        );
        text = rows.map((row) => row["QUERY PLAN"]).join("\n");
        tx.rollback();
      });
    } catch (error) {
      if (!(error instanceof TransactionRollbackError)) throw error;
    }
    return text;
  }

  it("can answer each kind of search from a trigram index", async () => {
    await book({
      email: "robin@example.com",
      name: "Robin Ash",
      phone: "416 555 0123",
    });

    expect(
      await plan(
        "bookings",
        sql`select 1 from bookings where guest_name ilike '%robin%' or guest_name %> 'robyn'`,
      ),
    ).toContain("bookings_guest_name_trgm_idx");
    expect(
      await plan(
        "guest_profiles",
        sql`select 1 from guest_profiles where email ilike '%robin%' or email %> 'robin'`,
      ),
    ).toContain("guest_profiles_email_trgm_idx");
    expect(
      await plan(
        "bookings",
        sql`select 1 from bookings where regexp_replace(guest_phone, '[^0-9]', '', 'g') like '%5550123%'`,
      ),
    ).toContain("bookings_guest_phone_digits_trgm_idx");
  });
});
