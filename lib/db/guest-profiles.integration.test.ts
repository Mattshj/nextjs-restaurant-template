import { readFileSync } from "node:fs";

import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { LocationId } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { recordBookingEvent } from "./booking-events";
import { UNIQUE_VIOLATION, violates } from "./errors";
import { findGuestProfile } from "./guest-profiles";
import {
  bookings,
  diningTables,
  guestProfiles,
  guests,
  locations,
  staff,
} from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

const CHECK_VIOLATION = "23514";
/** Noon on Friday 4 December 2026 in Toronto. */
const NOW = new Date("2026-12-04T17:00:00Z");
const EMAIL = "alex@example.com";

let tableId: string;
let day = 0;

/**
 * A booking at Downtown (Toronto). Each one is on its own day unless
 * `date` is given, so none overlap on the table.
 */
async function book({
  email = EMAIL,
  date,
  time = "19:00",
  locationId = "downtown",
  partySize = 2,
  status = "confirmed",
  arrival = null,
  guestName = "Alex Doe",
  guestPhone = "416 555 0199",
  confirmedAt = new Date("2026-11-01T12:00:00Z"),
}: {
  email?: string | null;
  date?: string;
  time?: string;
  locationId?: LocationId;
  partySize?: number;
  status?: "confirmed" | "cancelled";
  arrival?: "seated" | "no_show" | null;
  guestName?: string;
  guestPhone?: string | null;
  confirmedAt?: Date;
} = {}): Promise<string> {
  const serviceDate =
    date ?? new Date(Date.UTC(2026, 0, 1 + day++)).toISOString().slice(0, 10);
  const [hour, minute] = time.split(":").map(Number);
  const table =
    locationId === "downtown"
      ? tableId
      : (
          await db
            .select({ id: diningTables.id })
            .from(diningTables)
            .where(eq(diningTables.locationId, locationId))
            .limit(1)
        )[0].id;
  const [row] = await db
    .insert(bookings)
    .values({
      locationId,
      tableId: table,
      serviceDate,
      startTime: time,
      endTime: `${String(hour + 2).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      partySize,
      status,
      reference: `R${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      guestName,
      guestEmail: email,
      guestPhone,
      confirmedAt,
      cancelledAt: status === "cancelled" ? confirmedAt : null,
      arrival,
      arrivalMarkedAt: arrival ? confirmedAt : null,
    })
    .returning({ id: bookings.id });
  return row.id;
}

async function profiles() {
  return db.select().from(guestProfiles).orderBy(asc(guestProfiles.email));
}

async function profileId(email = EMAIL) {
  const [row] = await db
    .select({ id: guestProfiles.id })
    .from(guestProfiles)
    .where(eq(guestProfiles.email, email));
  return row.id;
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
  await db.delete(guests);
  await db.delete(staff);
  day = 0;
});

afterAll(async () => {
  await close();
});

describe("guest_profiles", () => {
  it("gets one profile per email, in lower case, from any booking written with one", async () => {
    await book({ email: "Alex@Example.com" });
    await book({ email: "alex@example.com" });
    await book({ email: null, guestName: "Walk-in" });
    const later = await book({ email: null });

    expect((await profiles()).map((row) => row.email)).toEqual([EMAIL]);

    // Adding an email later, e.g. from a script, creates its profile too.
    await db
      .update(bookings)
      .set({ guestEmail: "Sam@Example.com" })
      .where(eq(bookings.id, later));
    expect((await profiles()).map((row) => row.email)).toEqual([
      EMAIL,
      "sam@example.com",
    ]);
  });

  it("makes one profile when bookings for a new email arrive at once", async () => {
    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        book({ date: `2026-02-${String(index + 1).padStart(2, "0")}` }),
      ),
    );

    expect(await profiles()).toHaveLength(1);
  });

  it.each([
    [
      "an email not in lower case",
      "Alex@example.com",
      "guest_profiles_email_lower_case",
    ],
    ["an empty email", "", "guest_profiles_email_length"],
    [
      "an email over 254 characters",
      `${"a".repeat(250)}@x.io`,
      "guest_profiles_email_length",
    ],
  ])("refuses %s", async (_, email, constraint) => {
    await expect(db.insert(guestProfiles).values({ email })).rejects.toSatisfy(
      (error) => violates(error, CHECK_VIOLATION, constraint),
    );
  });

  it("refuses a second profile for an email", async () => {
    await db.insert(guestProfiles).values({ email: EMAIL });

    await expect(
      db.insert(guestProfiles).values({ email: EMAIL }),
    ).rejects.toSatisfy((error) =>
      violates(error, UNIQUE_VIOLATION, "guest_profiles_email_unique"),
    );
  });

  it("are backfilled for earlier bookings, dated from each email's first", async () => {
    const first = new Date("2025-03-01T12:00:00Z");
    await book({ email: "Alex@Example.com", confirmedAt: first });
    await book({ confirmedAt: new Date("2026-01-01T12:00:00Z") });
    await book({ email: "sam@example.com" });
    await book({ email: null });
    // As before the migration: bookings, but no profiles.
    await db.delete(guestProfiles);

    // The migration's last statement is the backfill.
    const migration = readFileSync(
      "drizzle/0019_guest_profiles_trigger.sql",
      "utf8",
    );
    const backfill = migration.split("--> statement-breakpoint").at(-1)!;
    await db.execute(sql.raw(backfill));

    expect(
      (await profiles()).map(({ email, createdAt }) => ({ email, createdAt })),
    ).toEqual([
      { email: EMAIL, createdAt: first },
      { email: "sam@example.com", createdAt: new Date("2026-11-01T12:00:00Z") },
    ]);
  });
});

describe("findGuestProfile", () => {
  it("is null for an id that isn't a profile's", async () => {
    expect(
      await findGuestProfile(db, crypto.randomUUID(), { now: NOW }),
    ).toBeNull();
  });

  it("counts every booking made with the email, in any case", async () => {
    await book({ date: "2026-10-02", arrival: "seated", partySize: 2 });
    await book({
      date: "2026-10-09",
      arrival: "seated",
      partySize: 4,
      email: "ALEX@example.com",
    });
    await book({
      date: "2026-11-06",
      arrival: "seated",
      partySize: 3,
      locationId: "riverside",
    });
    await book({ date: "2026-11-13", arrival: "no_show", partySize: 6 });
    // Confirmed but never marked, and over: neither a visit nor upcoming.
    await book({ date: "2026-11-20", partySize: 2 });
    await book({ date: "2026-11-27", status: "cancelled", partySize: 12 });
    // Today at noon in Toronto has started; a minute later hasn't.
    await book({ date: "2026-12-04", time: "12:00", partySize: 2 });
    await book({ date: "2026-12-05", time: "12:01", partySize: 2 });
    await book({ email: "someone@example.com", arrival: "seated" });

    const profile = await findGuestProfile(db, await profileId(), {
      now: NOW,
    });

    expect(profile?.stats).toEqual({
      bookings: 8,
      upcoming: 1,
      visits: 3,
      noShows: 1,
      cancellations: 1,
      // (2 + 4 + 3 + 6 + 2 + 2 + 2) / 7, leaving out the cancelled 12.
      averagePartySize: 3,
      favouriteLocation: "downtown",
      firstVisit: "2026-10-02",
      lastVisit: "2026-11-06",
    });
    expect(profile?.bookings).toHaveLength(8);
  });

  it("has nothing to count for a guest who only cancelled", async () => {
    await book({ status: "cancelled" });

    const profile = await findGuestProfile(db, await profileId(), {
      now: NOW,
    });

    expect(profile?.stats).toMatchObject({
      bookings: 1,
      cancellations: 1,
      averagePartySize: null,
      favouriteLocation: null,
      firstVisit: null,
      lastVisit: null,
    });
  });

  it("takes the name from the latest booking, and the latest phone given", async () => {
    await book({
      guestName: "Alex Doe",
      guestPhone: "416 555 0100",
      confirmedAt: new Date("2026-01-01T12:00:00Z"),
    });
    await book({
      guestName: "Alex Dee",
      guestPhone: null,
      confirmedAt: new Date("2026-06-01T12:00:00Z"),
    });

    const profile = await findGuestProfile(db, await profileId(), {
      now: NOW,
    });

    expect(profile).toMatchObject({
      email: EMAIL,
      name: "Alex Dee",
      phone: "416 555 0100",
    });
  });

  it("says whether the guest has a confirmed account", async () => {
    await book();
    const id = await profileId();
    await db
      .insert(guests)
      .values({ name: "Alex Doe", email: EMAIL, emailVerified: false });
    expect((await findGuestProfile(db, id, { now: NOW }))?.hasAccount).toBe(
      false,
    );

    await db.update(guests).set({ emailVerified: true });
    expect((await findGuestProfile(db, id, { now: NOW }))?.hasAccount).toBe(
      true,
    );
  });

  it("lists the latest bookings first, up to the limit, while counting them all", async () => {
    await book({ date: "2026-10-01" });
    await book({ date: "2026-10-03" });
    await book({ date: "2026-10-02" });

    const profile = await findGuestProfile(db, await profileId(), {
      now: NOW,
      limit: 2,
    });

    expect(profile?.bookings.map((booking) => booking.date)).toEqual([
      "2026-10-03",
      "2026-10-02",
    ]);
    expect(profile?.stats.bookings).toBe(3);
    expect(profile?.bookings[0]).toMatchObject({
      locationId: "downtown",
      timeZone: "America/Toronto",
      time: "19:00",
      status: "confirmed",
    });
  });

  it("gives each booking's history with the staff member who acted", async () => {
    const id = await book({ date: "2026-10-02", arrival: "seated" });
    const [{ id: staffId }] = await db
      .insert(staff)
      .values({ name: "Sam Host", email: "sam@example.com" })
      .returning({ id: staff.id });
    await recordBookingEvent(db, {
      bookingId: id,
      at: new Date("2026-10-01T12:00:00Z"),
      actor: "guest",
      staffId: null,
      kind: "confirmed",
      details: {},
    });
    await recordBookingEvent(db, {
      bookingId: id,
      at: new Date("2026-10-02T23:05:00Z"),
      actor: "staff",
      staffId,
      kind: "seated",
      details: {},
    });

    const read = async () =>
      (await findGuestProfile(db, await profileId(), { now: NOW }))?.bookings[0]
        .timeline;

    expect(await read()).toEqual([
      {
        at: "2026-10-01T12:00:00.000Z",
        by: "guest",
        kind: "confirmed",
        staffName: null,
      },
      {
        at: "2026-10-02T23:05:00.000Z",
        by: "restaurant",
        kind: "seated",
        staffName: "Sam Host",
      },
    ]);

    // Removing the account keeps the event and forgets who it was.
    await db.delete(staff).where(eq(staff.id, staffId));
    expect((await read())?.[1]).toMatchObject({
      by: "restaurant",
      staffName: null,
    });
  });
});
