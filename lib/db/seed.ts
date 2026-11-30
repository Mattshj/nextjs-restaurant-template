import { sql } from "drizzle-orm";

import { SERVICE_TIMES } from "@/lib/booking";
import { locations as siteLocations } from "@/lib/data/locations";
import type { LocationId } from "@/lib/types";

import type { Database } from "./client";
import { diningTables, locations, serviceTimes } from "./schema";

/**
 * Floor plan per location: how many tables of each size.
 *
 * Seed data for development and tests, not real floor plans. Every room has
 * an 8-seat table; only Old Town, the room with private dining, has a
 * 12-seat table, so parties of 9–12 can only book there.
 */
const floorPlans: Record<LocationId, { seats: number; count: number }[]> = {
  downtown: [
    { seats: 2, count: 4 },
    { seats: 4, count: 4 },
    { seats: 6, count: 2 },
    { seats: 8, count: 1 },
  ],
  riverside: [
    { seats: 2, count: 2 },
    { seats: 4, count: 4 },
    { seats: 6, count: 2 },
    { seats: 8, count: 1 },
  ],
  "old-town": [
    { seats: 2, count: 2 },
    { seats: 4, count: 3 },
    { seats: 6, count: 1 },
    { seats: 8, count: 1 },
    { seats: 12, count: 1 },
  ],
};

/** ISO weekdays each location opens. Old Town is closed on Mondays. */
const openWeekdays: Record<LocationId, number[]> = {
  downtown: [1, 2, 3, 4, 5, 6, 7],
  riverside: [1, 2, 3, 4, 5, 6, 7],
  "old-town": [2, 3, 4, 5, 6, 7],
};

/**
 * Every location's timezone. A placeholder until real addresses exist: the
 * seeding machine's zone keeps local demos in step with the browser's date.
 */
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Loads locations, tables and service times. Safe to run repeatedly:
 * locations are updated to match the website content, other existing rows
 * are left as they are, and bookings are never touched.
 */
export async function seed(db: Database) {
  await db.transaction(async (tx) => {
    await tx
      .insert(locations)
      .values(
        siteLocations.map(({ id, name, summary }) => ({
          id,
          name,
          summary,
          timezone,
        })),
      )
      .onConflictDoUpdate({
        target: locations.id,
        set: {
          name: sql`excluded.name`,
          summary: sql`excluded.summary`,
          timezone: sql`excluded.timezone`,
        },
      });

    await tx
      .insert(diningTables)
      .values(
        siteLocations.flatMap((location) => {
          let number = 0;
          return floorPlans[location.id].flatMap(({ seats, count }) =>
            Array.from({ length: count }, () => ({
              locationId: location.id,
              label: `T${++number}`,
              seats,
            })),
          );
        }),
      )
      .onConflictDoNothing();

    await tx
      .insert(serviceTimes)
      .values(
        siteLocations.flatMap((location) =>
          openWeekdays[location.id].flatMap((weekday) =>
            SERVICE_TIMES.map((startTime) => ({
              locationId: location.id,
              weekday,
              startTime,
            })),
          ),
        ),
      )
      .onConflictDoNothing();
  });
}
