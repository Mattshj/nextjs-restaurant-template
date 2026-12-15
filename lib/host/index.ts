import "server-only";

import { requireManager, requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  addWalkIn,
  listDayBookings,
  localClock,
  markArrival,
  type SeatedWalkIn,
} from "@/lib/db/host";
import { getLocationInsights, type LocationInsights } from "@/lib/db/insights";
import { listDayOrders, moveOrder } from "@/lib/db/order-list";
import type { OrderMove } from "@/lib/orders";
import type {
  DayBooking,
  DayOrder,
  LocationId,
  OrderStatus,
} from "@/lib/types";

import { parseDayParams, type DayParams } from "./day";
import {
  parseInsightsLocation,
  parseInsightsRange,
  type InsightsParams,
  type InsightsRange,
} from "./range";
import type { ArrivalMark } from "./rules";

/** One location's bookings for one day, as the host dashboard shows them. */
export type DaySheet = {
  locationId: LocationId;
  /** The day shown, `YYYY-MM-DD`. */
  date: string;
  /** Today at the location, in its timezone. */
  today: string;
  /** The time at the location when the sheet was read, `HH:mm`. */
  now: string;
  bookings: DayBooking[];
};

/** One location's pickup orders for one day, as the orders page shows them. */
export type DayOrders = {
  locationId: LocationId;
  /** The day shown, `YYYY-MM-DD`. */
  date: string;
  /** Today at the location, in its timezone. */
  today: string;
  orders: DayOrder[];
};

/** A location's numbers for a range, as the insights page shows them. */
export type Insights = InsightsRange & {
  /** Today at the location, for the range presets. */
  today: string;
  /** Why the URL's range wasn't used, or `null`. */
  rangeError: string | null;
  numbers: LocationInsights;
};

/*
 * The staff data access layer for the host dashboard. Each function checks
 * the session itself before it reads or changes anything, whoever calls it.
 */

/** The day sheet for the dashboard's URL parameters. */
export async function getDaySheet(params: DayParams): Promise<DaySheet> {
  await requireStaff();
  const { locationId, date } = parseDayParams(params);
  const db = getDb();
  const clock = await localClock(db, locationId);
  const day = date ?? clock.date;
  return {
    locationId,
    date: day,
    today: clock.date,
    now: clock.time,
    bookings: await listDayBookings(db, { locationId, date: day }),
  };
}

/**
 * Marks one of today's bookings seated or a no-show, or undoes the mark.
 *
 * @throws {HostActionError} if it can't be done (see `markArrival`).
 */
export async function setArrival(input: {
  bookingId: string;
  arrival: ArrivalMark;
}): Promise<void> {
  const member = await requireStaff();
  await markArrival(getDb(), { ...input, staffId: member.id });
}

/**
 * Seats a walk-in at the smallest free table that fits.
 *
 * @throws {HostActionError} if it can't be done (see `addWalkIn`).
 */
export async function seatWalkIn(input: {
  locationId: LocationId;
  partySize: number;
  guestName: string;
}): Promise<SeatedWalkIn> {
  const member = await requireStaff();
  return addWalkIn(getDb(), { ...input, staffId: member.id });
}

/** The pickup orders for the orders page's URL parameters. */
export async function getDayOrders(params: DayParams): Promise<DayOrders> {
  await requireStaff();
  const { locationId, date } = parseDayParams(params);
  const db = getDb();
  const { date: today } = await localClock(db, locationId);
  const day = date ?? today;
  return {
    locationId,
    date: day,
    today,
    orders: await listDayOrders(db, { locationId, date: day }),
  };
}

/**
 * Moves a pickup order on, recording who did it.
 *
 * @throws {HostActionError} if it can't be done (see `moveOrder`).
 */
export async function setOrderStatus(input: {
  orderId: string;
  from: OrderStatus;
  to: OrderMove;
}): Promise<void> {
  const member = await requireStaff();
  await moveOrder(getDb(), { ...input, staffId: member.id });
}

/**
 * A location's insights for the page's URL parameters: the last 28 days at
 * the location unless `?from=` and `?to=` choose a valid range.
 * Managers only.
 *
 * @throws {ManagersOnlyError} for a signed-in host.
 */
export async function getInsights(params: InsightsParams): Promise<Insights> {
  await requireManager();
  const locationId = parseInsightsLocation(params);
  const db = getDb();
  const { date: today } = await localClock(db, locationId);
  const { from, to, error } = parseInsightsRange(params, today);
  return {
    locationId,
    from,
    to,
    today,
    rangeError: error,
    numbers: await getLocationInsights(db, { locationId, from, to }),
  };
}
