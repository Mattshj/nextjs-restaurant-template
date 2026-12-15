import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createMemoryMailer } from "@/lib/email/mailer";
import {
  ENQUIRY_BUDGET_MAX,
  ENQUIRY_CHANGED_MESSAGE,
  ENQUIRY_MESSAGE_MAX,
  ENQUIRY_OCCASION_MAX,
  ENQUIRY_PARTY_MAX,
  ENQUIRY_PARTY_MIN,
  ENQUIRY_PHONE_MAX,
  EnquiryActionError,
  EVENT_DATE_PAST_MESSAGE,
  EVENT_DATE_TOO_FAR_MESSAGE,
  EventDateError,
} from "@/lib/enquiries/rules";
import { GUEST_EMAIL_MAX, GUEST_NAME_MAX } from "@/lib/booking";
import type { Enquiry, EnquiryStatus } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import {
  changeEnquiryStatus,
  countEnquiries,
  createEnquiry,
  listEnquiries,
} from "./enquiries";
import { FOREIGN_KEY_VIOLATION, violates } from "./errors";
import { sendDueEmails } from "./outbox";
import {
  emailOutbox,
  enquiries,
  enquiryStatusChanges,
  locations,
  staff,
} from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

const CHECK_VIOLATION = "23514";
const NOW = new Date("2026-12-04T19:00:00Z");
const minutesAfter = (minutes: number) =>
  new Date(NOW.getTime() + minutes * 60_000);

const enquiry: Enquiry = {
  name: "Alex Doe",
  email: "Alex@Example.com",
  phone: "416 555 0123",
  locationId: "old-town",
  date: "2027-02-12",
  partySize: 24,
  budget: "about 60 a head",
  occasion: "A birthday",
  message: "Two coeliacs.\nA ramp, please.",
};

/** A row as the website writes it, for testing the table's own rules. */
const row = {
  guestName: "Alex Doe",
  guestEmail: "alex@example.com",
  locationId: "old-town",
  eventDate: "2027-02-12",
  partySize: 24,
  createdAt: NOW,
};

let sam: string;

/** The error a call rejects with. */
async function failureOf(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    return error;
  }
  throw new Error("Expected the call to fail.");
}

/** Adds an enquiry straight to the table, and returns its id. */
async function add(values: Partial<typeof enquiries.$inferInsert> = {}) {
  const [{ id }] = await db
    .insert(enquiries)
    .values({ ...row, ...values })
    .returning({ id: enquiries.id });
  return id;
}

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
});

beforeEach(async () => {
  await db.delete(enquiries);
  await db.delete(emailOutbox);
  await db.delete(staff);
  [{ id: sam }] = await db
    .insert(staff)
    .values({ name: "Sam Host", email: "sam@example.com" })
    .returning({ id: staff.id });
});

afterAll(async () => {
  await close();
});

describe("createEnquiry", () => {
  it("saves the enquiry as new and queues its acknowledgement", async () => {
    await createEnquiry(db, enquiry, { now: NOW });

    const { enquiries: saved } = await listEnquiries(db);
    expect(saved).toEqual([
      {
        ...enquiry,
        id: expect.any(String),
        status: "new",
        sentAt: NOW.toISOString(),
        timeZone: expect.any(String),
        changes: [],
      },
    ]);
    const emails = await db.select().from(emailOutbox);
    expect(emails).toMatchObject([
      {
        kind: "enquiry_received",
        bookingId: null,
        recipient: "Alex@Example.com",
        status: "pending",
      },
    ]);
    // Only what the email says: none of the guest's free text.
    expect(emails[0].details).toEqual({
      name: "Alex Doe",
      locationId: "old-town",
      date: "2027-02-12",
      partySize: 24,
    });
  });

  it("is acknowledged by the worker, which leaves its details alone", async () => {
    await createEnquiry(db, enquiry, { now: NOW });
    const [queued] = await db.select().from(emailOutbox);
    const mailer = createMemoryMailer();

    expect(
      await sendDueEmails(db, mailer, {
        siteUrl: new URL("https://hearthwick.example"),
        now: () => new Date(Date.now() + 60_000),
      }),
    ).toEqual({ sent: 1, retrying: 0, failed: 0 });

    expect(mailer.sent[0]).toMatchObject({
      to: "Alex@Example.com",
      subject: "We have your private dining enquiry: Hearthwick Old Town",
    });
    const [sent] = await db.select().from(emailOutbox);
    expect(sent).toMatchObject({ status: "sent", details: queued.details });
  });

  it("queues no email for an enquiry the database refuses", async () => {
    const failure = await failureOf(
      createEnquiry(db, { ...enquiry, partySize: 1 }, { now: NOW }),
    );

    expect(
      violates(failure, CHECK_VIOLATION, "enquiries_party_size_range"),
    ).toBe(true);
    expect(await db.$count(emailOutbox)).toBe(0);
  });

  it("judges the date by the location's own day", async () => {
    // 02:30 UTC on the 5th is still the evening of the 4th in Toronto.
    await db
      .update(locations)
      .set({ timezone: "America/Toronto" })
      .where(eq(locations.id, "old-town"));
    const now = new Date("2026-12-05T02:30:00Z");

    await createEnquiry(db, { ...enquiry, date: "2026-12-04" }, { now });
    for (const [date, message] of [
      ["2026-12-03", EVENT_DATE_PAST_MESSAGE],
      ["2028-12-05", EVENT_DATE_TOO_FAR_MESSAGE],
    ]) {
      const failure = await failureOf(
        createEnquiry(db, { ...enquiry, date }, { now }),
      );
      expect(failure).toBeInstanceOf(EventDateError);
      expect((failure as Error).message).toBe(message);
    }
    expect(await db.$count(enquiries)).toBe(1);
  });
});

describe("enquiries constraints", () => {
  it("allow the optional answers to be left out, and every limit to be met", async () => {
    await add();
    await add({
      guestName: "x".repeat(GUEST_NAME_MAX),
      guestEmail: `a@${"x".repeat(GUEST_EMAIL_MAX - 2)}`,
      guestPhone: "1".repeat(ENQUIRY_PHONE_MAX),
      partySize: ENQUIRY_PARTY_MAX,
      budget: "x".repeat(ENQUIRY_BUDGET_MAX),
      occasion: "x".repeat(ENQUIRY_OCCASION_MAX),
      message: "x".repeat(ENQUIRY_MESSAGE_MAX),
      // Today, a day behind UTC; and two years on, a day ahead of it.
      eventDate: "2026-12-03",
    });
    await add({ partySize: ENQUIRY_PARTY_MIN, eventDate: "2028-12-04" });
  });

  it.each([
    ["enquiries_guest_name", { guestName: "" }],
    ["enquiries_guest_name", { guestName: " \n\t" }],
    ["enquiries_guest_name", { guestName: "x".repeat(GUEST_NAME_MAX + 1) }],
    ["enquiries_guest_email", { guestEmail: " \n" }],
    ["enquiries_guest_email", { guestEmail: "alex.example.com" }],
    ["enquiries_guest_email", { guestEmail: "alex@example.com\n@" }],
    [
      "enquiries_guest_email",
      { guestEmail: `a@${"x".repeat(GUEST_EMAIL_MAX - 1)}` },
    ],
    ["enquiries_guest_phone", { guestPhone: "" }],
    ["enquiries_guest_phone", { guestPhone: "call me" }],
    [
      "enquiries_guest_phone",
      { guestPhone: "1".repeat(ENQUIRY_PHONE_MAX + 1) },
    ],
    ["enquiries_party_size_range", { partySize: ENQUIRY_PARTY_MIN - 1 }],
    ["enquiries_party_size_range", { partySize: ENQUIRY_PARTY_MAX + 1 }],
    ["enquiries_event_date_range", { eventDate: "2026-12-02" }],
    ["enquiries_event_date_range", { eventDate: "2029-01-01" }],
    ["enquiries_budget", { budget: " \n" }],
    ["enquiries_budget", { budget: "x".repeat(ENQUIRY_BUDGET_MAX + 1) }],
    ["enquiries_occasion", { occasion: "" }],
    ["enquiries_occasion", { occasion: "x".repeat(ENQUIRY_OCCASION_MAX + 1) }],
    ["enquiries_message", { message: "\n\n" }],
    ["enquiries_message", { message: "x".repeat(ENQUIRY_MESSAGE_MAX + 1) }],
  ])("%s refuses %j", async (constraint, values) => {
    const failure = await failureOf(add(values));

    expect(violates(failure, CHECK_VIOLATION, constraint)).toBe(true);
  });

  it("needs a real location", async () => {
    const failure = await failureOf(add({ locationId: "uptown" }));

    expect(
      violates(
        failure,
        FOREIGN_KEY_VIOLATION,
        "enquiries_location_id_locations_id_fk",
      ),
    ).toBe(true);
  });
});

describe("changeEnquiryStatus", () => {
  it("moves the enquiry on and records who did, oldest first", async () => {
    const enquiryId = await add();

    await changeEnquiryStatus(db, {
      enquiryId,
      from: "new",
      to: "contacted",
      staffId: sam,
      now: minutesAfter(1),
    });
    await changeEnquiryStatus(db, {
      enquiryId,
      from: "contacted",
      to: "confirmed",
      staffId: sam,
      now: minutesAfter(2),
    });

    const { enquiries: listed } = await listEnquiries(db);
    expect(listed).toMatchObject([
      {
        status: "confirmed",
        changes: [
          {
            to: "contacted",
            by: "Sam Host",
            at: minutesAfter(1).toISOString(),
          },
          {
            to: "confirmed",
            by: "Sam Host",
            at: minutesAfter(2).toISOString(),
          },
        ],
      },
    ]);
  });

  it("lets only one of two people who saw the same status change it", async () => {
    const enquiryId = await add();

    const results = await Promise.allSettled(
      (["contacted", "closed"] as const).map((to) =>
        changeEnquiryStatus(db, { enquiryId, from: "new", to, staffId: sam }),
      ),
    );

    const refused = results.filter((result) => result.status === "rejected");
    expect(refused).toHaveLength(1);
    expect(refused[0].reason).toBeInstanceOf(EnquiryActionError);
    expect(refused[0].reason.message).toBe(ENQUIRY_CHANGED_MESSAGE);
    // One change, and the record of it agrees.
    const [saved] = await db.select().from(enquiries);
    const changes = await db.select().from(enquiryStatusChanges);
    expect(changes).toHaveLength(1);
    expect(changes[0].toStatus).toBe(saved.status);
  });

  it("changes nothing when the change can't be recorded", async () => {
    const enquiryId = await add();

    const failure = await failureOf(
      changeEnquiryStatus(db, {
        enquiryId,
        from: "new",
        to: "closed",
        staffId: "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60",
      }),
    );

    expect(
      violates(
        failure,
        FOREIGN_KEY_VIOLATION,
        "enquiry_status_changes_staff_id_staff_id_fk",
      ),
    ).toBe(true);
    const [saved] = await db.select().from(enquiries);
    expect(saved.status).toBe("new");
  });

  it("keeps a change when its author's account is removed", async () => {
    const enquiryId = await add();
    await changeEnquiryStatus(db, {
      enquiryId,
      from: "new",
      to: "contacted",
      staffId: sam,
    });

    await db.delete(staff);

    const { enquiries: listed } = await listEnquiries(db);
    expect(listed[0].changes).toMatchObject([{ to: "contacted", by: null }]);
  });
});

describe("enquiry_status_changes constraints", () => {
  it("refuses a change to the same status", async () => {
    const enquiryId = await add();

    const failure = await failureOf(
      db
        .insert(enquiryStatusChanges)
        .values({ enquiryId, fromStatus: "new", toStatus: "new" }),
    );

    expect(
      violates(failure, CHECK_VIOLATION, "enquiry_status_changes_differ"),
    ).toBe(true);
  });

  it("goes with its enquiry", async () => {
    const enquiryId = await add();
    await changeEnquiryStatus(db, {
      enquiryId,
      from: "new",
      to: "closed",
      staffId: sam,
    });

    await db.delete(enquiries);

    expect(await db.$count(enquiryStatusChanges)).toBe(0);
  });
});

describe("listEnquiries", () => {
  const named = (guestName: string, status: EnquiryStatus, minutes: number) =>
    add({ guestName, status, createdAt: minutesAfter(minutes) });

  /** Every page's names, following the cursors. */
  async function allPages(options: {
    status?: EnquiryStatus;
    pageSize: number;
  }) {
    const pages: string[][] = [];
    let after = null;
    do {
      const page = await listEnquiries(db, { ...options, after });
      pages.push(page.enquiries.map((item) => item.name));
      after = page.next;
    } while (after);
    return pages;
  }

  beforeEach(async () => {
    await named("Old new", "new", 0);
    await named("Closed", "closed", 1);
    await named("Contacted", "contacted", 2);
    await named("Recent new", "new", 3);
    await named("Confirmed", "confirmed", 4);
  });

  it("puts new enquiries first, then the latest", async () => {
    expect(await allPages({ pageSize: 10 })).toEqual([
      ["Recent new", "Old new", "Confirmed", "Contacted", "Closed"],
    ]);
  });

  it("pages through without skipping or repeating any", async () => {
    expect(await allPages({ pageSize: 2 })).toEqual([
      ["Recent new", "Old new"],
      ["Confirmed", "Contacted"],
      ["Closed"],
    ]);
  });

  it("pages through enquiries sent within the same millisecond", async () => {
    await db.delete(enquiries);
    for (const microseconds of [100, 200, 300, 300]) {
      const id = await named(String(microseconds), "closed", 0);
      await db.execute(
        sql`update enquiries set created_at = created_at + make_interval(secs => ${microseconds / 1e6}) where id = ${id}`,
      );
    }

    expect((await allPages({ pageSize: 1 })).flat()).toEqual([
      "300",
      "300",
      "200",
      "100",
    ]);
  });

  it("doesn't skip any when the last one on a page is then dealt with", async () => {
    const first = await listEnquiries(db, { pageSize: 1 });
    await db
      .update(enquiries)
      .set({ status: "contacted" })
      .where(eq(enquiries.id, first.enquiries[0].id));

    const second = await listEnquiries(db, { pageSize: 1, after: first.next });

    expect(second.enquiries.map((item) => item.name)).toEqual(["Old new"]);
  });

  it("limits the list to a status, and counts them all", async () => {
    expect(await allPages({ status: "new", pageSize: 1 })).toEqual([
      ["Recent new"],
      ["Old new"],
    ]);
    expect(await countEnquiries(db)).toEqual({
      new: 2,
      contacted: 1,
      confirmed: 1,
      closed: 1,
    });
  });

  it("keeps each enquiry's changes to itself", async () => {
    const rows = await db
      .select({ id: enquiries.id, status: enquiries.status })
      .from(enquiries)
      .where(eq(enquiries.status, "new"))
      .orderBy(asc(enquiries.createdAt));
    for (const { id } of rows) {
      await changeEnquiryStatus(db, {
        enquiryId: id,
        from: "new",
        to: "closed",
        staffId: sam,
      });
    }

    const { enquiries: listed } = await listEnquiries(db);

    expect(listed.map((item) => [item.name, item.changes.length])).toEqual([
      ["Confirmed", 0],
      ["Recent new", 1],
      ["Contacted", 0],
      ["Closed", 0],
      ["Old new", 1],
    ]);
  });
});
