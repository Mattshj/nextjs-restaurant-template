import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import type { HoldRequest, LocationId } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { createDatabaseBookingService } from "./bookings";
import { markArrival } from "./host";
import { locations, staff } from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

// Tuesday 1 December 2026, noon in Toronto (17:00 UTC).
const NOON = new Date("2026-12-01T17:00:00Z");
const FRIDAY = "2026-12-04";
const SATURDAY = "2026-12-05";
// Friday 4 December, 9:00 pm in Toronto: the bookings' evening, at Downtown.
const FRIDAY_NIGHT = new Date("2026-12-05T02:00:00Z");

const alex = {
  name: "Alex Doe",
  email: "alex@example.com",
  phone: "416 555 0199",
  notes: "",
};
const sam = { ...alex, name: "Sam Roe", email: "sam@example.com" };

const serviceAt = (now: Date) =>
  createDatabaseBookingService(db, { now: () => now });
const service = serviceAt(NOON);

/** Confirms a booking for a party of two; returns its id and reference. */
async function book(
  locationId: LocationId,
  date: string,
  time: string,
  guest = alex,
) {
  const request: HoldRequest = { locationId, date, time, partySize: 2 };
  const hold = await service.holdTable(request);
  const { id, reference } = await service.confirmBooking(hold.id, guest);
  return { id, lookup: { reference, email: guest.email } };
}

/** The host marking arrivals in these tests. */
let staffId: string;

/** Marks an arrival on Friday night, as a host at Downtown would. */
const mark = (bookingId: string, arrival: "seated" | "no_show" | null) =>
  markArrival(db, { bookingId, arrival, staffId, now: FRIDAY_NIGHT });

beforeEach(async () => {
  await truncateAll(db);
  await seed(db);
  // Fixed zones keep "upcoming" independent of the machine running the
  // tests; Riverside's differs, to show each booking uses its own.
  await db.update(locations).set({ timezone: "America/Toronto" });
  await db
    .update(locations)
    .set({ timezone: "Asia/Tokyo" })
    .where(eq(locations.id, "riverside"));
  [{ id: staffId }] = await db
    .insert(staff)
    .values({ name: "Sam Host", email: "host@example.com" })
    .returning({ id: staff.id });
});

afterAll(async () => {
  await close();
});

describe("getGuestStats", () => {
  it("has nothing to count for an email without bookings", async () => {
    await book("downtown", FRIDAY, "19:00", sam);

    expect(await service.getGuestStats(alex.email)).toEqual({
      upcoming: 0,
      visits: 0,
      favouriteLocation: null,
    });
  });

  it("counts only this email's bookings, in any case", async () => {
    await book("downtown", FRIDAY, "19:00");
    await book("downtown", SATURDAY, "19:00");
    await book("old-town", FRIDAY, "19:00");
    // Someone else's: more of them, all at Old Town, one seated.
    const theirs = await book("downtown", FRIDAY, "17:30", sam);
    await book("old-town", SATURDAY, "17:30", sam);
    await book("old-town", SATURDAY, "18:00", sam);
    await mark(theirs.id, "seated");
    // A live hold is nobody's booking yet.
    await service.holdTable({
      locationId: "old-town",
      date: SATURDAY,
      time: "19:00",
      partySize: 2,
    });

    for (const email of [alex.email, "ALEX@Example.COM"]) {
      expect(await service.getGuestStats(email)).toEqual({
        upcoming: 3,
        visits: 0,
        favouriteLocation: "downtown",
      });
    }
    expect(await service.getGuestStats(sam.email)).toEqual({
      upcoming: 2,
      visits: 1,
      favouriteLocation: "old-town",
    });
  });

  it("counts a visit for each booking seated now, not marked a no-show or undone", async () => {
    const seated = await book("downtown", FRIDAY, "17:30");
    const undone = await book("downtown", FRIDAY, "18:00");
    const noShow = await book("downtown", FRIDAY, "18:45");
    const later = await book("downtown", FRIDAY, "21:00");
    await mark(seated.id, "seated");
    await mark(undone.id, "seated");
    await mark(undone.id, null);
    await mark(noShow.id, "no_show");
    // Seated before its time: it has started, so it isn't coming up.
    await mark(later.id, "seated");

    expect(await serviceAt(FRIDAY_NIGHT).getGuestStats(alex.email)).toEqual({
      upcoming: 0,
      visits: 2,
      favouriteLocation: "downtown",
    });
  });

  it("counts as upcoming exactly the bookings the account can still change", async () => {
    await book("downtown", FRIDAY, "19:00");
    // 19:00 on Friday in Tokyo is 05:00 on Friday in Toronto.
    await book("riverside", FRIDAY, "19:00");
    const cancelled = await book("downtown", SATURDAY, "19:00");
    await service.cancelBooking(cancelled.lookup);

    const at = async (instant: string) => {
      const later = serviceAt(new Date(instant));
      const changeable = (await later.listBookingsForEmail(alex.email)).filter(
        (booking) => booking.canChange,
      ).length;
      const { upcoming } = await later.getGuestStats(alex.email);
      expect(upcoming).toBe(changeable);
      return upcoming;
    };

    expect(await at("2026-12-01T17:00:00Z")).toBe(2);
    // 18:59 in Tokyo, then 19:00: Riverside's has started.
    expect(await at("2026-12-04T09:59:00Z")).toBe(2);
    expect(await at("2026-12-04T10:00:00Z")).toBe(1);
    // 18:59:59 in Toronto is still before 19:00; 19:00 is not.
    expect(await at("2026-12-04T23:59:59Z")).toBe(1);
    expect(await at("2026-12-05T00:00:00Z")).toBe(0);
  });

  it("names a favourite once a location has two confirmed bookings", async () => {
    const first = await book("old-town", FRIDAY, "19:00");
    await book("downtown", FRIDAY, "19:00");
    expect((await service.getGuestStats(alex.email)).favouriteLocation).toBe(
      null,
    );

    await book("old-town", SATURDAY, "19:00");
    expect((await service.getGuestStats(alex.email)).favouriteLocation).toBe(
      "old-town",
    );

    // A cancelled booking doesn't count towards it.
    await service.cancelBooking(first.lookup);
    expect((await service.getGuestStats(alex.email)).favouriteLocation).toBe(
      null,
    );
  });

  it("breaks a tie for favourite with the latest day booked", async () => {
    await book("old-town", FRIDAY, "19:00");
    await book("old-town", FRIDAY, "21:00");
    await book("downtown", FRIDAY, "19:00");
    await book("downtown", SATURDAY, "19:00");

    expect((await service.getGuestStats(alex.email)).favouriteLocation).toBe(
      "downtown",
    );
  });
});
