import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { locations as siteLocations } from "@/lib/data/locations";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { isOverlapConflict, isReferenceTaken } from "./availability";
import {
  BOOKINGS_NO_OVERLAP,
  bookings,
  diningTables,
  locations,
  serviceTimes,
  staff,
} from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
});

afterAll(async () => {
  await close();
});

beforeEach(async () => {
  await db.delete(bookings);
});

async function tableAt(locationId: string) {
  const [table] = await db
    .select()
    .from(diningTables)
    .where(eq(diningTables.locationId, locationId))
    .limit(1);
  return table;
}

let references = 0;

/**
 * A booking on `table`, with the details a confirmed booking needs (and a
 * fresh reference each time, since references are unique).
 */
function bookingFor(table: { id: string; locationId: string }) {
  return {
    locationId: table.locationId,
    tableId: table.id,
    serviceDate: "2026-12-04",
    startTime: "19:00",
    endTime: "21:00",
    partySize: 2,
    guestName: "Test Guest",
    reference: `REF${++references}`,
    confirmedAt: new Date("2026-12-01T17:00:00Z"),
  };
}

describe("seed data", () => {
  it("loads the same locations as the website content", async () => {
    const rows = await db.select().from(locations).orderBy(locations.id);

    expect(rows.map((row) => row.id).sort()).toEqual(
      siteLocations.map((location) => location.id).sort(),
    );
  });

  it("closes Old Town on Mondays and opens the others every day", async () => {
    const oldTownMondays = await db
      .select()
      .from(serviceTimes)
      .where(
        and(
          eq(serviceTimes.locationId, "old-town"),
          eq(serviceTimes.weekday, 1),
        ),
      );
    const downtownDays = await db
      .selectDistinct({ weekday: serviceTimes.weekday })
      .from(serviceTimes)
      .where(eq(serviceTimes.locationId, "downtown"));

    expect(oldTownMondays).toEqual([]);
    expect(downtownDays).toHaveLength(7);
  });

  it("only seats parties of 9–12 at Old Town", async () => {
    const largeTables = await db
      .select({ locationId: diningTables.locationId })
      .from(diningTables)
      .where(eq(diningTables.seats, 12));

    expect(largeTables).toEqual([{ locationId: "old-town" }]);
  });

  it("can be run again without duplicating anything", async () => {
    const before = await db.$count(diningTables);

    await seed(db);

    expect(await db.$count(diningTables)).toBe(before);
    expect(await db.$count(serviceTimes)).toBe(7 * 7 + 7 * 7 + 6 * 7);
  });
});

describe("schema constraints", () => {
  it("accepts a confirmed booking for a table at the same location", async () => {
    const table = await tableAt("downtown");

    await db
      .insert(bookings)
      .values({ ...bookingFor(table), status: "confirmed" });

    expect(await db.$count(bookings)).toBe(1);
  });

  it("rejects a booking whose table belongs to another location", async () => {
    const riversideTable = await tableAt("riverside");

    await expect(
      db.insert(bookings).values({
        ...bookingFor(riversideTable),
        locationId: "downtown",
        status: "confirmed",
      }),
    ).rejects.toThrow();
  });

  it("requires holds to expire, and only holds", async () => {
    const table = await tableAt("downtown");

    await expect(
      db.insert(bookings).values({ ...bookingFor(table), status: "held" }),
    ).rejects.toThrow();
    await expect(
      db.insert(bookings).values({
        ...bookingFor(table),
        status: "confirmed",
        holdExpiresAt: new Date("2026-12-04T19:10:00Z"),
      }),
    ).rejects.toThrow();
  });

  it("rejects party sizes outside 1–12 and seatings that end before they start", async () => {
    const table = await tableAt("downtown");

    await expect(
      db.insert(bookings).values({
        ...bookingFor(table),
        partySize: 13,
        status: "confirmed",
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(bookings).values({
        ...bookingFor(table),
        endTime: "18:00",
        status: "confirmed",
      }),
    ).rejects.toThrow();
  });

  it("keeps seatings between 30 minutes and 4 hours", async () => {
    for (const seatingMinutes of [29, 241]) {
      await expect(
        db
          .update(locations)
          .set({ seatingMinutes })
          .where(eq(locations.id, "downtown")),
      ).rejects.toThrow();
    }
  });

  describe(`${BOOKINGS_NO_OVERLAP}`, () => {
    it("rejects a booking that overlaps another on the same table", async () => {
      const table = await tableAt("downtown");
      await db
        .insert(bookings)
        .values({ ...bookingFor(table), status: "confirmed" });

      const overlapping = db.insert(bookings).values({
        ...bookingFor(table),
        startTime: "20:00",
        endTime: "22:00",
        status: "held",
        holdExpiresAt: new Date("2026-12-04T19:10:00Z"),
      });

      await expect(overlapping).rejects.toSatisfy(isOverlapConflict);
    });

    it("counts expired holds, which the availability service clears", async () => {
      const table = await tableAt("downtown");
      const hold = {
        ...bookingFor(table),
        reference: null, // holds get a reference only when confirmed
        status: "held" as const,
        holdExpiresAt: new Date("2020-01-01T00:00:00Z"),
      };
      await db.insert(bookings).values(hold);

      await expect(db.insert(bookings).values(hold)).rejects.toSatisfy(
        isOverlapConflict,
      );
    });

    it("allows back-to-back seatings and the same time on another table", async () => {
      const [first, second] = await db
        .select()
        .from(diningTables)
        .where(eq(diningTables.locationId, "downtown"))
        .limit(2);

      await db.insert(bookings).values([
        { ...bookingFor(first), status: "confirmed" },
        {
          ...bookingFor(first),
          startTime: "21:00",
          endTime: "23:00",
          status: "confirmed",
        },
        { ...bookingFor(second), status: "confirmed" },
      ]);

      expect(await db.$count(bookings)).toBe(3);
    });

    it("ignores cancelled bookings", async () => {
      const table = await tableAt("downtown");

      await db.insert(bookings).values([
        {
          ...bookingFor(table),
          status: "cancelled",
          cancelledAt: new Date("2026-12-02T09:00:00Z"),
        },
        { ...bookingFor(table), status: "confirmed" },
      ]);

      expect(await db.$count(bookings)).toBe(2);
    });

    it("ignores no-shows, but not seated guests", async () => {
      const table = await tableAt("downtown");
      const marked = (arrival: "seated" | "no_show") => ({
        ...bookingFor(table),
        status: "confirmed" as const,
        arrival,
        arrivalMarkedAt: new Date("2026-12-04T19:20:00Z"),
      });
      await db.insert(bookings).values(marked("no_show"));

      // The no-show's table can be given away…
      await db.insert(bookings).values(marked("seated"));
      // …but a seated party still holds it.
      await expect(
        db
          .insert(bookings)
          .values({ ...bookingFor(table), status: "confirmed" }),
      ).rejects.toSatisfy(isOverlapConflict);
      // And the no-show can't be undone while someone else is there.
      await expect(
        db
          .update(bookings)
          .set({ arrival: null, arrivalMarkedAt: null })
          .where(eq(bookings.arrival, "no_show")),
      ).rejects.toSatisfy(isOverlapConflict);
    });
  });

  describe("arrivals", () => {
    it("are recorded for confirmed bookings only", async () => {
      const table = await tableAt("downtown");
      const arrivalMarkedAt = new Date("2026-12-04T19:05:00Z");

      await expect(
        db.insert(bookings).values({
          ...bookingFor(table),
          status: "cancelled",
          cancelledAt: arrivalMarkedAt,
          arrival: "seated",
          arrivalMarkedAt,
        }),
      ).rejects.toThrow();
      await db.insert(bookings).values({
        ...bookingFor(table),
        status: "confirmed",
        arrival: "seated",
        arrivalMarkedAt,
      });
      expect(await db.$count(bookings)).toBe(1);
    });

    it("say when they were marked, and only when marked", async () => {
      const table = await tableAt("downtown");

      await expect(
        db.insert(bookings).values({
          ...bookingFor(table),
          status: "confirmed",
          arrival: "no_show",
        }),
      ).rejects.toThrow();
      await expect(
        db.insert(bookings).values({
          ...bookingFor(table),
          status: "confirmed",
          arrivalMarkedAt: new Date("2026-12-04T19:05:00Z"),
        }),
      ).rejects.toThrow();
    });

    it("say who marked them only while marked, and outlive the account", async () => {
      const table = await tableAt("downtown");
      const [member] = await db
        .insert(staff)
        .values({ name: "Sam Host", email: "sam.schema@example.com" })
        .returning({ id: staff.id });

      await expect(
        db.insert(bookings).values({
          ...bookingFor(table),
          status: "confirmed",
          arrivalMarkedBy: member.id,
        }),
      ).rejects.toThrow();
      const [marked] = await db
        .insert(bookings)
        .values({
          ...bookingFor(table),
          status: "confirmed",
          arrival: "seated",
          arrivalMarkedAt: new Date("2026-12-04T19:05:00Z"),
          arrivalMarkedBy: member.id,
        })
        .returning({ id: bookings.id });

      await db.delete(staff).where(eq(staff.id, member.id));
      const [row] = await db
        .select()
        .from(bookings)
        .where(eq(bookings.id, marked.id));
      expect(row).toMatchObject({ arrival: "seated", arrivalMarkedBy: null });
    });

    it("default bookings to the online source", async () => {
      const table = await tableAt("downtown");
      const [row] = await db
        .insert(bookings)
        .values({ ...bookingFor(table), status: "confirmed" })
        .returning({ source: bookings.source, arrival: bookings.arrival });

      expect(row).toEqual({ source: "online", arrival: null });
    });
  });

  describe("confirmed bookings", () => {
    it("must say who they're for, how to quote them and when they were confirmed", async () => {
      const table = await tableAt("downtown");

      for (const missing of ["guestName", "reference", "confirmedAt"]) {
        await expect(
          db.insert(bookings).values({
            ...bookingFor(table),
            [missing]: null,
            status: "confirmed",
          }),
        ).rejects.toThrow();
      }
    });

    it("never share a reference", async () => {
      const [first, second] = await db
        .select()
        .from(diningTables)
        .where(eq(diningTables.locationId, "downtown"))
        .limit(2);
      await db.insert(bookings).values({
        ...bookingFor(first),
        reference: "7K3Q9P",
        status: "confirmed",
      });

      await expect(
        db.insert(bookings).values({
          ...bookingFor(second),
          reference: "7K3Q9P",
          status: "confirmed",
        }),
      ).rejects.toSatisfy(isReferenceTaken);
    });

    it("keep special requests to 500 characters", async () => {
      const table = await tableAt("downtown");

      await expect(
        db.insert(bookings).values({
          ...bookingFor(table),
          notes: "x".repeat(501),
          status: "confirmed",
        }),
      ).rejects.toThrow();
    });
  });

  it("records when a booking was cancelled, and only for cancelled ones", async () => {
    const table = await tableAt("downtown");
    const cancelledAt = new Date("2026-12-02T09:00:00Z");

    await expect(
      db.insert(bookings).values({
        ...bookingFor(table),
        status: "cancelled",
        cancelledAt: null,
      }),
    ).rejects.toThrow();
    await expect(
      db
        .insert(bookings)
        .values({ ...bookingFor(table), status: "confirmed", cancelledAt }),
    ).rejects.toThrow();
  });

  it("rejects a table with more than 12 seats", async () => {
    await expect(
      db
        .insert(diningTables)
        .values({ locationId: "downtown", label: "T99", seats: 13 }),
    ).rejects.toThrow();
  });
});
