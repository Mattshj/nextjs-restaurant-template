import { asc, eq, inArray } from "drizzle-orm";

import type { BookingTimelineEvent, StaffTimelineEvent } from "@/lib/types";

import type { Database } from "./client";
import {
  bookingEvents,
  staff,
  type BookingEventActor,
  type BookingEventContent,
} from "./schema";
import type { Transaction } from "./seating";

/** An event to record: which booking, when, who, and what happened. */
export type NewBookingEvent = {
  bookingId: string;
  /** When it happened, by the caller's clock. */
  at: Date;
} & BookingEventActor &
  BookingEventContent;

/**
 * Records an event in a booking's history. Call it inside the transaction
 * that changes the booking, after the change itself, so the two commit or
 * roll back together.
 */
export async function recordBookingEvent(
  tx: Transaction | Database,
  { bookingId, at, actor, staffId, kind, details }: NewBookingEvent,
): Promise<void> {
  await tx.insert(bookingEvents).values({
    bookingId,
    createdAt: at,
    actor,
    staffId,
    kind,
    details,
  });
}

/**
 * A booking's history as its guest sees it, oldest first. Staff appear
 * only as "the restaurant": no staff id or name leaves this function.
 * Look the booking up for the guest first; this doesn't check who asks.
 */
export async function listBookingTimeline(
  db: Database,
  bookingId: string,
): Promise<BookingTimelineEvent[]> {
  const rows = await db
    .select({
      kind: bookingEvents.kind,
      actor: bookingEvents.actor,
      details: bookingEvents.details,
      createdAt: bookingEvents.createdAt,
    })
    .from(bookingEvents)
    .where(eq(bookingEvents.bookingId, bookingId))
    .orderBy(asc(bookingEvents.createdAt), asc(bookingEvents.id));
  return rows.map((row) =>
    toTimelineEvent({
      at: row.createdAt,
      actor: row.actor,
      // The `booking_events_*` checks keep kind and details together.
      ...({ kind: row.kind, details: row.details } as BookingEventContent),
    }),
  );
}

/**
 * The histories of several bookings as staff see them, with who acted, in
 * one query: oldest first for each booking. A booking with no events maps
 * to an empty list.
 */
export async function listStaffTimelines(
  db: Database,
  bookingIds: string[],
): Promise<Map<string, StaffTimelineEvent[]>> {
  const timelines = new Map<string, StaffTimelineEvent[]>(
    bookingIds.map((id) => [id, []]),
  );
  if (bookingIds.length === 0) return timelines;
  const rows = await db
    .select({
      bookingId: bookingEvents.bookingId,
      kind: bookingEvents.kind,
      actor: bookingEvents.actor,
      details: bookingEvents.details,
      createdAt: bookingEvents.createdAt,
      staffName: staff.name,
    })
    .from(bookingEvents)
    .leftJoin(staff, eq(staff.id, bookingEvents.staffId))
    .where(inArray(bookingEvents.bookingId, bookingIds))
    .orderBy(asc(bookingEvents.createdAt), asc(bookingEvents.id));
  for (const row of rows) {
    timelines.get(row.bookingId)?.push({
      ...toTimelineEvent({
        at: row.createdAt,
        actor: row.actor,
        ...({ kind: row.kind, details: row.details } as BookingEventContent),
      }),
      staffName: row.staffName,
    });
  }
  return timelines;
}

/** One recorded event as its guest sees it. */
function toTimelineEvent(
  event: { at: Date; actor: BookingEventActor["actor"] } & BookingEventContent,
): BookingTimelineEvent {
  const base = {
    at: event.at.toISOString(),
    by: event.actor === "staff" ? ("restaurant" as const) : ("guest" as const),
  };
  switch (event.kind) {
    case "changed":
      return {
        ...base,
        kind: "changed",
        from: event.details.from,
        to: event.details.to,
      };
    case "arrival_undone":
      return { ...base, kind: "arrival_undone", undid: event.details.undid };
    default:
      return { ...base, kind: event.kind };
  }
}
