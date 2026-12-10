import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { GUEST_NAME_MAX } from "@/lib/booking";
import {
  BOOKING_CHANGED_MESSAGE,
  HostActionError,
  NOT_DUE_MESSAGE,
  NOT_TODAY_MESSAGE,
  TABLE_GIVEN_AWAY_MESSAGE,
  TOO_LATE_FOR_WALK_IN_MESSAGE,
  noTableMessage,
} from "@/lib/host/rules";
import type { LocationId } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import {
  addWalkIn,
  listDayBookings,
  localClock,
  localToday,
  markArrival,
} from "./host";
import {
  bookings,
  diningTables,
  guestProfiles,
  guestProfileTags,
  locations,
  staff,
} from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

const FRIDAY = "2026-12-04";
const CONFIRMED_AT = new Date("2026-12-01T17:00:00Z");

let references = 0;

/** The location's tables by label, e.g. { T1: "…uuid…" }. */
async function tablesAt(locationId: LocationId) {
  const rows = await db
    .select()
    .from(diningTables)
    .where(eq(diningTables.locationId, locationId))
    .orderBy(asc(diningTables.label));
  return Object.fromEntries(rows.map((row) => [row.label, row.id]));
}

async function addBooking(
  locationId: LocationId,
  tableId: string,
  {
    date = FRIDAY,
    start = "19:00",
    end = "21:00",
    status = "confirmed",
    guestName = "Alex Doe",
    email = null,
    notes = null,
    arrival = null,
    holdExpiresAt = new Date("2026-12-04T23:10:00Z"),
  }: {
    date?: string;
    start?: string;
    end?: string;
    status?: "held" | "confirmed" | "cancelled";
    guestName?: string;
    email?: string | null;
    notes?: string | null;
    arrival?: "seated" | "no_show" | null;
    holdExpiresAt?: Date;
  } = {},
): Promise<string> {
  const held = status === "held";
  const [row] = await db
    .insert(bookings)
    .values({
      locationId,
      tableId,
      serviceDate: date,
      startTime: start,
      endTime: end,
      partySize: 2,
      status,
      holdExpiresAt: held ? holdExpiresAt : null,
      reference: held ? null : `REF${String(++references).padStart(3, "0")}`,
      guestName: held ? null : guestName,
      guestEmail: held ? null : email,
      guestPhone: held ? null : "416 555 0199",
      notes,
      confirmedAt: held ? null : CONFIRMED_AT,
      cancelledAt: status === "cancelled" ? CONFIRMED_AT : null,
      arrival,
      arrivalMarkedAt: arrival ? CONFIRMED_AT : null,
    })
    .returning({ id: bookings.id });
  return row.id;
}

/** A booking's row, for checking what a host action changed. */
async function rowOf(id: string) {
  const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
  return row;
}

/** The host making marks in these tests. */
let staffId: string;

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
  [{ id: staffId }] = await db
    .insert(staff)
    .values({ name: "Sam Host", email: "sam@example.com" })
    .returning({ id: staff.id });
  await db
    .update(locations)
    .set({ timezone: "America/Toronto" })
    .where(eq(locations.id, "downtown"));
  await db
    .update(locations)
    .set({ timezone: "Asia/Tokyo" })
    .where(eq(locations.id, "riverside"));
});

afterAll(async () => {
  await close();
});

beforeEach(async () => {
  await db.delete(bookings);
});

describe("listDayBookings", () => {
  it("lists the day's bookings by time, then table, with what hosts need", async () => {
    const tables = await tablesAt("downtown");
    await addBooking("downtown", tables.T2, {
      start: "19:00",
      guestName: "Late",
      notes: "Window seat",
    });
    await addBooking("downtown", tables.T1, {
      start: "19:00",
      guestName: "Same time",
    });
    await addBooking("downtown", tables.T3, {
      start: "17:30",
      end: "19:30",
      guestName: "Early",
    });

    const day = await listDayBookings(db, {
      locationId: "downtown",
      date: FRIDAY,
    });

    expect(day.map((booking) => booking.guestName)).toEqual([
      "Early",
      "Same time",
      "Late",
    ]);
    expect(day[2]).toEqual({
      id: expect.any(String),
      reference: expect.stringMatching(/^REF\d{3}$/),
      status: "confirmed",
      time: "19:00",
      endTime: "21:00",
      partySize: 2,
      table: "T2",
      guestName: "Late",
      guestPhone: "416 555 0199",
      notes: "Window seat",
      arrival: null,
      markedBy: null,
      source: "online",
      guestProfileId: null,
      guest: null,
    });
    expect(day[0].notes).toBe("");
  });

  it("links each booking made with an email to the guest's profile", async () => {
    const tables = await tablesAt("downtown");
    const id = await addBooking("downtown", tables.T1, { guestName: "Alex" });
    await addBooking("downtown", tables.T2, { guestName: "No email" });
    await db
      .update(bookings)
      .set({ guestEmail: "Alex@Example.com" })
      .where(eq(bookings.id, id));
    const [profile] = await db
      .select()
      .from(guestProfiles)
      .where(eq(guestProfiles.email, "alex@example.com"));

    const day = await listDayBookings(db, {
      locationId: "downtown",
      date: FRIDAY,
    });

    expect(
      day.map(({ guestName, guestProfileId }) => [guestName, guestProfileId]),
    ).toEqual([
      ["Alex", profile.id],
      ["No email", null],
    ]);
  });

  it("brings each guest's tags, and their visits and no-shows before this booking", async () => {
    await db.delete(guestProfiles);
    const downtown = await tablesAt("downtown");
    const riverside = await tablesAt("riverside");
    const email = "alex@example.com";
    // Before Friday evening: a visit, a no-show elsewhere, a cancellation,
    // and a visit earlier the same day.
    await addBooking("downtown", downtown.T1, {
      date: "2026-11-20",
      email,
      arrival: "seated",
    });
    await addBooking("riverside", riverside.T1, {
      date: "2026-11-27",
      email: "ALEX@example.com",
      arrival: "no_show",
    });
    await addBooking("downtown", downtown.T1, {
      date: "2026-11-28",
      email,
      status: "cancelled",
    });
    await addBooking("downtown", downtown.T2, {
      start: "12:00",
      end: "14:00",
      email,
      guestName: "Alex at lunch",
      arrival: "seated",
    });
    // Friday evening, then a visit after it, which doesn't count.
    await addBooking("downtown", downtown.T1, { email, guestName: "Alex" });
    await addBooking("downtown", downtown.T1, {
      date: "2026-12-11",
      email,
      arrival: "seated",
    });
    await addBooking("downtown", downtown.T3, { guestName: "No email" });
    const [profile] = await db
      .select()
      .from(guestProfiles)
      .where(eq(guestProfiles.email, email));
    await db.insert(guestProfileTags).values([
      { profileId: profile.id, tag: "allergy" },
      { profileId: profile.id, tag: "vip" },
    ]);

    const day = await listDayBookings(db, {
      locationId: "downtown",
      date: FRIDAY,
    });

    expect(day.map(({ guestName, guest }) => [guestName, guest])).toEqual([
      [
        "Alex at lunch",
        { tags: ["vip", "allergy"], visitsBefore: 1, noShowsBefore: 1 },
      ],
      ["Alex", { tags: ["vip", "allergy"], visitsBefore: 2, noShowsBefore: 1 }],
      ["No email", null],
    ]);
  });

  it("calls a guest with no history a first visit, with no tags", async () => {
    await db.delete(guestProfiles);
    const tables = await tablesAt("downtown");
    await addBooking("downtown", tables.T1, {
      email: "new@example.com",
      guestName: "New",
    });

    const [row] = await listDayBookings(db, {
      locationId: "downtown",
      date: FRIDAY,
    });

    expect(row.guest).toEqual({ tags: [], visitsBefore: 0, noShowsBefore: 0 });
  });

  it("includes cancelled bookings but never holds", async () => {
    const tables = await tablesAt("downtown");
    await addBooking("downtown", tables.T1, { status: "cancelled" });
    await addBooking("downtown", tables.T2, { status: "held" });

    const day = await listDayBookings(db, {
      locationId: "downtown",
      date: FRIDAY,
    });

    expect(day.map((booking) => booking.status)).toEqual(["cancelled"]);
  });

  it("leaves out other days and other locations", async () => {
    const downtown = await tablesAt("downtown");
    const riverside = await tablesAt("riverside");
    await addBooking("downtown", downtown.T1, { date: "2026-12-05" });
    await addBooking("riverside", riverside.T1);

    expect(
      await listDayBookings(db, { locationId: "downtown", date: FRIDAY }),
    ).toEqual([]);
    expect(
      await db.$count(
        bookings,
        and(
          eq(bookings.locationId, "riverside"),
          eq(bookings.serviceDate, FRIDAY),
        ),
      ),
    ).toBe(1);
  });
});

describe("localToday", () => {
  it("gives each location's own date at the same instant", async () => {
    // 23:30 UTC on 4 December: still the 4th in Toronto, the 5th in Tokyo.
    const instant = new Date("2026-12-04T23:30:00Z");

    expect(await localToday(db, "downtown", instant)).toBe("2026-12-04");
    expect(await localToday(db, "riverside", instant)).toBe("2026-12-05");
  });

  it("rejects an unknown location", async () => {
    await expect(
      localToday(db, "nowhere" as LocationId, new Date()),
    ).rejects.toThrow('Unknown location "nowhere".');
  });
});

describe("localClock", () => {
  it("gives the date and time at the location", async () => {
    const instant = new Date("2026-12-04T23:30:00Z");

    expect(await localClock(db, "downtown", instant)).toEqual({
      date: "2026-12-04",
      time: "18:30",
    });
    expect(await localClock(db, "riverside", instant)).toEqual({
      date: "2026-12-05",
      time: "08:30",
    });
  });
});

// Friday 4 December in Toronto (UTC-5).
const at = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, 4, hours + 5, minutes));
};

/** The host action's error message, or "" if it worked. */
async function failure(action: Promise<unknown>) {
  try {
    await action;
    return "";
  } catch (error) {
    if (error instanceof HostActionError) return error.message;
    throw error;
  }
}

describe("markArrival", () => {
  it("seats a guest, and undoes it", async () => {
    const tables = await tablesAt("downtown");
    const id = await addBooking("downtown", tables.T1);

    await markArrival(db, {
      staffId,
      bookingId: id,
      arrival: "seated",
      now: at("18:55"),
    });
    expect(await rowOf(id)).toMatchObject({
      status: "confirmed",
      arrival: "seated",
      arrivalMarkedAt: at("18:55"),
      arrivalMarkedBy: staffId,
    });

    await markArrival(db, {
      staffId,
      bookingId: id,
      arrival: null,
      now: at("19:00"),
    });
    expect(await rowOf(id)).toMatchObject({
      status: "confirmed",
      arrival: null,
      arrivalMarkedAt: null,
      arrivalMarkedBy: null,
    });
  });

  it("shows on the day sheet who made each mark, until their account is removed", async () => {
    const tables = await tablesAt("downtown");
    const id = await addBooking("downtown", tables.T1);
    const [{ id: other }] = await db
      .insert(staff)
      .values({
        name: "Kim Manager",
        email: "kim@example.com",
        role: "manager",
      })
      .returning({ id: staff.id });

    await markArrival(db, {
      bookingId: id,
      arrival: "seated",
      staffId: other,
      now: at("18:55"),
    });
    const sheet = () =>
      listDayBookings(db, { locationId: "downtown", date: FRIDAY });
    expect((await sheet())[0]).toMatchObject({
      arrival: "seated",
      markedBy: "Kim Manager",
    });

    await db.delete(staff).where(eq(staff.id, other));
    expect((await sheet())[0]).toMatchObject({
      arrival: "seated",
      markedBy: null,
    });
    expect((await rowOf(id)).arrivalMarkedAt).toEqual(at("18:55"));
  });

  it("marks a no-show only once the booking's time has passed", async () => {
    const tables = await tablesAt("downtown");
    const id = await addBooking("downtown", tables.T1);

    expect(
      await failure(
        markArrival(db, {
          staffId,
          bookingId: id,
          arrival: "no_show",
          now: at("18:59"),
        }),
      ),
    ).toBe(NOT_DUE_MESSAGE);
    await markArrival(db, {
      staffId,
      bookingId: id,
      arrival: "no_show",
      now: at("19:00"),
    });
    expect((await rowOf(id)).arrival).toBe("no_show");
  });

  it("only marks today's bookings, in the location's timezone", async () => {
    const tables = await tablesAt("downtown");
    const id = await addBooking("downtown", tables.T1);

    // 9 pm on Thursday in Toronto is already Friday in UTC.
    const thursdayNight = new Date("2026-12-04T02:00:00Z");
    expect(
      await failure(
        markArrival(db, {
          staffId,
          bookingId: id,
          arrival: "seated",
          now: thursdayNight,
        }),
      ),
    ).toBe(NOT_TODAY_MESSAGE);
    expect((await rowOf(id)).arrival).toBeNull();
  });

  it("refuses a booking that changed since the sheet was shown", async () => {
    const tables = await tablesAt("downtown");
    const cancelled = await addBooking("downtown", tables.T1, {
      status: "cancelled",
    });
    const seated = await addBooking("downtown", tables.T2, {
      arrival: "seated",
    });
    const unmarked = await addBooking("downtown", tables.T3);
    const now = at("19:30");

    for (const attempt of [
      { bookingId: cancelled, arrival: "seated" as const },
      { bookingId: seated, arrival: "no_show" as const },
      { bookingId: unmarked, arrival: null },
      {
        bookingId: "6f0c1a52-0d7e-4d4e-9f43-6d0a9c1b2e11",
        arrival: "seated" as const,
      },
      { bookingId: "not-a-uuid", arrival: "seated" as const },
    ]) {
      expect(
        await failure(
          markArrival(db, {
            staffId,
            ...attempt,
            now,
          }),
        ),
      ).toBe(BOOKING_CHANGED_MESSAGE);
    }
    expect((await rowOf(seated)).arrival).toBe("seated");
  });

  it("can't undo a no-show once the table has gone to a walk-in", async () => {
    const tables = await tablesAt("downtown");
    // Every two-seat table is taken but T1, whose guests don't turn up.
    const id = await addBooking("downtown", tables.T1);
    for (const label of ["T2", "T3", "T4"]) {
      await addBooking("downtown", tables[label]);
    }
    await markArrival(db, {
      staffId,
      bookingId: id,
      arrival: "no_show",
      now: at("19:15"),
    });

    const walkIn = await addWalkIn(db, {
      staffId,
      locationId: "downtown",
      partySize: 2,
      guestName: "",
      now: at("19:20"),
    });
    expect(walkIn.table).toBe("T1");

    expect(
      await failure(
        markArrival(db, {
          staffId,
          bookingId: id,
          arrival: null,
          now: at("19:25"),
        }),
      ),
    ).toBe(TABLE_GIVEN_AWAY_MESSAGE);
    expect((await rowOf(id)).arrival).toBe("no_show");
  });

  it("removes a walk-in when its mark is undone", async () => {
    const walkIn = await addWalkIn(db, {
      staffId,
      locationId: "downtown",
      partySize: 2,
      guestName: "",
      now: at("19:00"),
    });

    await markArrival(db, {
      staffId,
      bookingId: walkIn.id,
      arrival: null,
      now: at("19:02"),
    });

    expect(await rowOf(walkIn.id)).toMatchObject({
      status: "cancelled",
      cancelledAt: at("19:02"),
      arrival: null,
      arrivalMarkedAt: null,
      arrivalMarkedBy: null,
    });
    // Its table is free again.
    const next = await addWalkIn(db, {
      staffId,
      locationId: "downtown",
      partySize: 2,
      guestName: "",
      now: at("19:03"),
    });
    expect(next.table).toBe(walkIn.table);
  });
});

describe("addWalkIn", () => {
  it("seats the party now, at the smallest free table, for a normal seating", async () => {
    const tables = await tablesAt("downtown");
    // T5 is the first four-seat table; it's taken until 19:30.
    await addBooking("downtown", tables.T5, { start: "17:30", end: "19:30" });

    const walkIn = await addWalkIn(db, {
      staffId,
      locationId: "downtown",
      partySize: 3,
      guestName: "  Jo  ",
      now: at("19:10"),
    });

    expect(walkIn).toEqual({
      id: expect.any(String),
      table: "T6",
      endTime: "21:10",
    });
    expect(await rowOf(walkIn.id)).toMatchObject({
      locationId: "downtown",
      tableId: tables.T6,
      serviceDate: FRIDAY,
      startTime: "19:10:00",
      endTime: "21:10:00",
      partySize: 3,
      status: "confirmed",
      source: "walk_in",
      arrival: "seated",
      arrivalMarkedAt: at("19:10"),
      arrivalMarkedBy: staffId,
      confirmedAt: at("19:10"),
      guestName: "Jo",
      guestEmail: null,
      guestPhone: null,
      reference: expect.stringMatching(/^[0-9A-Z]{6}$/),
    });
  });

  it("names the party Walk-in when the host doesn't ask", async () => {
    const walkIn = await addWalkIn(db, {
      staffId,
      locationId: "downtown",
      partySize: 2,
      guestName: " ",
      now: at("19:00"),
    });

    expect((await rowOf(walkIn.id)).guestName).toBe("Walk-in");
    const [listed] = await listDayBookings(db, {
      locationId: "downtown",
      date: FRIDAY,
    });
    expect(listed).toMatchObject({ source: "walk_in", arrival: "seated" });
  });

  it("won't seat a party at a table booked soon after", async () => {
    const tables = await tablesAt("downtown");
    // The 8-seat table is the only one for 7, and it's booked at 20:00.
    await addBooking("downtown", tables.T11, { start: "20:00", end: "22:00" });

    expect(
      await failure(
        addWalkIn(db, {
          staffId,
          locationId: "downtown",
          partySize: 7,
          guestName: "",
          now: at("19:00"),
        }),
      ),
    ).toBe(noTableMessage(7));
  });

  it("clears an expired hold on the table it chooses", async () => {
    const tables = await tablesAt("downtown");
    await addBooking("downtown", tables.T11, {
      status: "held",
      start: "19:00",
      holdExpiresAt: at("18:00"),
    });

    const walkIn = await addWalkIn(db, {
      staffId,
      locationId: "downtown",
      partySize: 8,
      guestName: "",
      now: at("19:00"),
    });

    expect(walkIn.table).toBe("T11");
    expect(await db.$count(bookings, eq(bookings.status, "held"))).toBe(0);
  });

  it("ends the seating by midnight, and refuses one too short to be worth it", async () => {
    const late = await addWalkIn(db, {
      staffId,
      locationId: "downtown",
      partySize: 2,
      guestName: "",
      now: at("22:45"),
    });
    expect(late.endTime).toBe("23:59");

    expect(
      await failure(
        addWalkIn(db, {
          staffId,
          locationId: "downtown",
          partySize: 2,
          guestName: "",
          now: at("23:30"),
        }),
      ),
    ).toBe(TOO_LATE_FOR_WALK_IN_MESSAGE);
  });

  it("checks the party size and name", async () => {
    for (const partySize of [0, 13, 2.5, Number.NaN]) {
      expect(
        await failure(
          addWalkIn(db, {
            staffId,
            locationId: "downtown",
            partySize,
            guestName: "",
            now: at("19:00"),
          }),
        ),
      ).toMatch(/^Party size must be/);
    }
    expect(
      await failure(
        addWalkIn(db, {
          staffId,
          locationId: "downtown",
          partySize: 2,
          guestName: "x".repeat(GUEST_NAME_MAX + 1),
          now: at("19:00"),
        }),
      ),
    ).toMatch(/characters or fewer/);
    expect(await db.$count(bookings)).toBe(0);
  });
});
