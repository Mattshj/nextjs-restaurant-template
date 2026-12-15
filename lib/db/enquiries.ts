import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";

import {
  ENQUIRIES_PAGE_SIZE,
  ENQUIRY_CHANGED_MESSAGE,
  EnquiryActionError,
  EventDateError,
  eventDateError,
  type EnquiryCursor,
} from "@/lib/enquiries/rules";
import type {
  Enquiry,
  EnquiryStatus,
  EnquiryStatusChange,
  LocationId,
  StaffEnquiry,
} from "@/lib/types";

import type { Database } from "./client";
import { localToday } from "./host";
import { enqueueEnquiryEmail } from "./outbox";
import {
  enquiries,
  enquiryStatusChanges,
  enquiryStatuses,
  locations,
  staff,
} from "./schema";

/**
 * Saves a private dining enquiry and queues the email acknowledging it, in
 * one transaction: an enquiry is never kept without its email, nor an
 * email queued for one that wasn't.
 *
 * @param enquiry - already checked with `validateEnquiry`; the table's
 *   checks back it up.
 * @throws {EventDateError} if the date is past, or too far ahead, where
 *   the location is.
 */
export async function createEnquiry(
  db: Database,
  enquiry: Enquiry,
  { now = new Date() }: { now?: Date } = {},
): Promise<void> {
  const today = await localToday(db, enquiry.locationId, now);
  const problem = eventDateError(enquiry.date, today);
  if (problem) throw new EventDateError(problem);

  await db.transaction(async (tx) => {
    await tx.insert(enquiries).values({
      guestName: enquiry.name,
      guestEmail: enquiry.email,
      guestPhone: enquiry.phone,
      locationId: enquiry.locationId,
      eventDate: enquiry.date,
      partySize: enquiry.partySize,
      budget: enquiry.budget,
      occasion: enquiry.occasion,
      message: enquiry.message,
      createdAt: now,
    });
    await enqueueEnquiryEmail(tx, {
      kind: "enquiry_received",
      recipient: enquiry.email,
      details: {
        name: enquiry.name,
        locationId: enquiry.locationId,
        date: enquiry.date,
        partySize: enquiry.partySize,
      },
    });
  });
}

/**
 * Moves an enquiry to another status and records who did, in one
 * transaction. The update only applies if the enquiry is still as the
 * staff member saw it, so two people working through the list can't
 * overwrite each other.
 *
 * @throws {EnquiryActionError} if it has changed since, or is gone.
 */
export async function changeEnquiryStatus(
  db: Database,
  {
    enquiryId,
    from,
    to,
    staffId,
    now = new Date(),
  }: {
    enquiryId: string;
    from: EnquiryStatus;
    to: EnquiryStatus;
    staffId: string;
    now?: Date;
  },
): Promise<void> {
  await db.transaction(async (tx) => {
    const changed = await tx
      .update(enquiries)
      .set({ status: to })
      .where(and(eq(enquiries.id, enquiryId), eq(enquiries.status, from)))
      .returning({ id: enquiries.id });
    if (changed.length === 0) {
      throw new EnquiryActionError(ENQUIRY_CHANGED_MESSAGE);
    }
    await tx.insert(enquiryStatusChanges).values({
      enquiryId,
      fromStatus: from,
      toStatus: to,
      staffId,
      createdAt: now,
    });
  });
}

/** How many enquiries have each status. */
export async function countEnquiries(
  db: Database,
): Promise<Record<EnquiryStatus, number>> {
  const rows = await db
    .select({ status: enquiries.status, total: count() })
    .from(enquiries)
    .groupBy(enquiries.status);
  const totals = new Map(rows.map((row) => [row.status, row.total]));
  return Object.fromEntries(
    enquiryStatuses.map((status) => [status, totals.get(status) ?? 0]),
  ) as Record<EnquiryStatus, number>;
}

/**
 * A page of enquiries for staff: new ones first, then the rest, each
 * newest first, with every change to their status and who made it.
 *
 * Pages are keyed on that order (new or not, when it was sent, id), never
 * an `OFFSET`, so an enquiry that arrives meanwhile doesn't repeat one.
 *
 * @param status - only these, or all of them if `null`.
 * @param after - the last enquiry of the page before, or `null` for the first page.
 * @returns the page, and where the next one starts (`null` on the last).
 */
export async function listEnquiries(
  db: Database,
  {
    status = null,
    after = null,
    pageSize = ENQUIRIES_PAGE_SIZE,
  }: {
    status?: EnquiryStatus | null;
    after?: EnquiryCursor | null;
    pageSize?: number;
  } = {},
): Promise<{ enquiries: StaffEnquiry[]; next: EnquiryCursor | null }> {
  const isNew = sql`(${enquiries.status} = 'new')`;
  const rows = await db
    .select({
      id: enquiries.id,
      name: enquiries.guestName,
      email: enquiries.guestEmail,
      phone: enquiries.guestPhone,
      locationId: enquiries.locationId,
      timeZone: locations.timezone,
      date: enquiries.eventDate,
      partySize: enquiries.partySize,
      budget: enquiries.budget,
      occasion: enquiries.occasion,
      message: enquiries.message,
      status: enquiries.status,
      createdAt: enquiries.createdAt,
    })
    .from(enquiries)
    .innerJoin(locations, eq(locations.id, enquiries.locationId))
    .where(
      and(
        status ? eq(enquiries.status, status) : undefined,
        // The time comes from the row itself: a JavaScript date would lose
        // PostgreSQL's microseconds, and skip or repeat a neighbour.
        after
          ? sql`(${isNew}, ${enquiries.createdAt}, ${enquiries.id}) < (${after.isNew}::boolean, (select last.created_at from enquiries last where last.id = ${after.id}::uuid), ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(isNew), desc(enquiries.createdAt), desc(enquiries.id))
    // One more than a page, to know whether there is another.
    .limit(pageSize + 1);

  const page = rows.slice(0, pageSize);
  const changes = await listStatusChanges(
    db,
    page.map((row) => row.id),
  );
  const last = page.at(-1);
  return {
    enquiries: page.map(({ createdAt, locationId, ...row }) => ({
      ...row,
      locationId: locationId as LocationId,
      sentAt: createdAt.toISOString(),
      changes: changes.get(row.id) ?? [],
    })),
    next:
      last && rows.length > pageSize
        ? { isNew: last.status === "new", id: last.id }
        : null,
  };
}

/** Each enquiry's status changes, oldest first, in one query. */
async function listStatusChanges(
  db: Database,
  ids: string[],
): Promise<Map<string, EnquiryStatusChange[]>> {
  const changes = new Map<string, EnquiryStatusChange[]>();
  if (ids.length === 0) return changes;
  const rows = await db
    .select({
      id: enquiryStatusChanges.id,
      enquiryId: enquiryStatusChanges.enquiryId,
      to: enquiryStatusChanges.toStatus,
      by: staff.name,
      at: enquiryStatusChanges.createdAt,
    })
    .from(enquiryStatusChanges)
    .leftJoin(staff, eq(staff.id, enquiryStatusChanges.staffId))
    .where(inArray(enquiryStatusChanges.enquiryId, ids))
    .orderBy(asc(enquiryStatusChanges.id));
  for (const { enquiryId, at, ...row } of rows) {
    const list = changes.get(enquiryId) ?? [];
    list.push({ ...row, at: at.toISOString() });
    changes.set(enquiryId, list);
  }
  return changes;
}
