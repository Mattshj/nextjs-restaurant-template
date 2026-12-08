import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { LocationId } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { listDayBookings, localToday } from "./host";
import { bookings, diningTables, locations } from "./schema";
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
    notes = null,
  }: {
    date?: string;
    start?: string;
    end?: string;
    status?: "held" | "confirmed" | "cancelled";
    guestName?: string;
    notes?: string | null;
  } = {},
) {
  const held = status === "held";
  await db.insert(bookings).values({
    locationId,
    tableId,
    serviceDate: date,
    startTime: start,
    endTime: end,
    partySize: 2,
    status,
    holdExpiresAt: held ? new Date("2026-12-04T23:10:00Z") : null,
    reference: held ? null : `REF${String(++references).padStart(3, "0")}`,
    guestName: held ? null : guestName,
    guestPhone: held ? null : "416 555 0199",
    notes,
    confirmedAt: held ? null : CONFIRMED_AT,
    cancelledAt: status === "cancelled" ? CONFIRMED_AT : null,
  });
}

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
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
    });
    expect(day[0].notes).toBe("");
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
