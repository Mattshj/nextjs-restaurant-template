import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { formatReference } from "@/lib/booking";
import { createMemoryMailer } from "@/lib/email/mailer";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { sendDueEmails } from "./outbox";
import {
  REMINDER_MIN_NOTICE_HOURS,
  REMINDER_WINDOW_HOURS,
  queueDueReminders,
} from "./reminders";
import {
  bookings,
  diningTables,
  emailOutbox,
  guests,
  locations,
  type NewBooking,
} from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

// Friday 4 December 2026, noon in Toronto (UTC-5).
const NOW = new Date("2026-12-04T17:00:00Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

let tables: { id: string; locationId: string }[];
let used = 0;
let referenceNumber = 0;

/**
 * A confirmed booking on its own table, so none overlap. `date` and
 * `time` are Toronto wall-clock time.
 */
async function booking(
  date: string,
  time: string,
  values: Partial<NewBooking> = {},
): Promise<string> {
  const table = tables[used++];
  referenceNumber++;
  const [hour, minute] = time.split(":").map(Number);
  const [row] = await db
    .insert(bookings)
    .values({
      locationId: table.locationId,
      tableId: table.id,
      serviceDate: date,
      startTime: time,
      endTime: `${String(hour + 2).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      partySize: 2,
      status: "confirmed",
      guestName: "Alex Doe",
      guestEmail: "alex@example.com",
      reference: `REF${String(referenceNumber).padStart(3, "0")}`,
      confirmedAt: hoursAgo(48),
      ...values,
    })
    .returning({ id: bookings.id });
  return row.id;
}

async function reminders() {
  return db
    .select({
      bookingId: emailOutbox.bookingId,
      recipient: emailOutbox.recipient,
      details: emailOutbox.details,
    })
    .from(emailOutbox)
    .where(eq(emailOutbox.kind, "booking_reminder"))
    .orderBy(asc(emailOutbox.createdAt));
}

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
  await db.update(locations).set({ timezone: "America/Toronto" });
  tables = await db
    .select({ id: diningTables.id, locationId: diningTables.locationId })
    .from(diningTables);
});

beforeEach(async () => {
  await db.delete(emailOutbox);
  await db.delete(bookings);
  await db.delete(guests);
  used = 0;
});

afterAll(async () => {
  await close();
});

describe("queueDueReminders", () => {
  it("reminds bookings starting within the window, in the location's timezone", async () => {
    // Saturday 11:00 in Toronto is 16:00 UTC: 23 hours ahead.
    const due = await booking("2026-12-05", "11:00");
    // 12:30 is 24.5 hours ahead; 11:30 this morning has passed.
    await booking("2026-12-05", "12:30");
    await booking("2026-12-04", "11:30");

    expect(await queueDueReminders(db, { now: NOW })).toBe(1);
    const [reminder] = await reminders();
    expect(reminder).toMatchObject({
      bookingId: due,
      recipient: "alex@example.com",
      details: {
        reference: "REF001",
        guestName: "Alex Doe",
        date: "2026-12-05",
        time: "11:00",
        partySize: 2,
      },
    });
    expect(REMINDER_WINDOW_HOURS).toBe(24);
  });

  it("skips cancelled bookings, arrivals and bookings made just now", async () => {
    await booking("2026-12-05", "10:00", {
      status: "cancelled",
      cancelledAt: hoursAgo(1),
    });
    await booking("2026-12-04", "18:00", {
      arrival: "seated",
      arrivalMarkedAt: hoursAgo(0),
    });
    await booking("2026-12-04", "19:00", {
      confirmedAt: hoursAgo(REMINDER_MIN_NOTICE_HOURS - 1),
    });
    const remembered = await booking("2026-12-04", "20:00", {
      confirmedAt: hoursAgo(REMINDER_MIN_NOTICE_HOURS + 1),
    });

    expect(await queueDueReminders(db, { now: NOW })).toBe(1);
    expect(await reminders()).toMatchObject([{ bookingId: remembered }]);
  });

  it("respects a confirmed account's choice, whatever the email's case", async () => {
    await db.insert(guests).values({
      name: "Alex Doe",
      email: "alex@example.com",
      emailVerified: true,
      reminderEmails: false,
    });
    await booking("2026-12-05", "10:00", { guestEmail: "ALEX@example.com" });

    expect(await queueDueReminders(db, { now: NOW })).toBe(0);
  });

  it("ignores an unconfirmed account's choice", async () => {
    await db.insert(guests).values({
      name: "Someone Else",
      email: "alex@example.com",
      emailVerified: false,
      reminderEmails: false,
    });
    await booking("2026-12-05", "10:00");

    expect(await queueDueReminders(db, { now: NOW })).toBe(1);
  });

  it("queues each reminder once, even from workers running at once", async () => {
    await booking("2026-12-05", "10:00");
    await booking("2026-12-05", "11:00");

    const counts = await Promise.all([
      queueDueReminders(db, { now: NOW }),
      queueDueReminders(db, { now: NOW }),
      queueDueReminders(db, { now: NOW }),
    ]);

    expect(counts.reduce((total, count) => total + count, 0)).toBe(2);
    expect(await reminders()).toHaveLength(2);
    expect(await queueDueReminders(db, { now: NOW })).toBe(0);
  });

  it("reminds a moved booking again for its new time", async () => {
    const id = await booking("2026-12-05", "10:00");
    await queueDueReminders(db, { now: NOW });

    await db
      .update(bookings)
      .set({ startTime: "11:00", endTime: "13:00" })
      .where(eq(bookings.id, id));

    expect(await queueDueReminders(db, { now: NOW })).toBe(1);
    expect((await reminders()).map((row) => row.details)).toMatchObject([
      { time: "10:00" },
      { time: "11:00" },
    ]);
  });

  it("is sent like any other booking email", async () => {
    const id = await booking("2026-12-05", "11:00");
    const [{ reference }] = await db
      .select({ reference: bookings.reference })
      .from(bookings)
      .where(eq(bookings.id, id));
    expect(reference).not.toBeNull();
    await queueDueReminders(db, { now: NOW });
    const mailer = createMemoryMailer();

    const pass = await sendDueEmails(db, mailer, {
      siteUrl: new URL("https://hearthwick.example"),
      now: () => NOW,
    });

    expect(pass.sent).toBe(1);
    expect(mailer.sent[0].to).toBe("alex@example.com");
    expect(mailer.sent[0].subject).toMatch(
      /^Reminder: Hearthwick .+, Saturday 5 December 2026, 11:00 am$/,
    );
    expect(mailer.sent[0].text).toContain(
      `Reference:  ${formatReference(reference ?? "")}`,
    );
    expect(
      await db
        .select()
        .from(emailOutbox)
        .where(
          and(
            eq(emailOutbox.kind, "booking_reminder"),
            eq(emailOutbox.status, "sent"),
          ),
        ),
    ).toHaveLength(1);
  });
});
