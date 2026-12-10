import { asc, eq } from "drizzle-orm";

import type { BookingTimelineEvent } from "@/lib/types";

import type { Database } from "./client";
import {
  bookingEvents,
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
