import { and, between, count, eq, gte, max, min, ne, sql } from "drizzle-orm";
import { getISODay } from "date-fns";

import { generateReference, parseIsoDate, zonedNow } from "@/lib/booking";
import {
  ORDERS_PER_PICKUP_TIME,
  ORDER_CLOSED_MESSAGES,
  ORDER_NOT_FOUND_MESSAGE,
  OrderError,
  PICKUP_TIME_UNAVAILABLE_MESSAGE,
  canGuestCancel,
  givesEnoughNotice,
  inMenuOrder,
  pickupDates,
  pickupTimesBetween,
} from "@/lib/orders";
import type {
  LocationId,
  ManagedOrder,
  OrderItem,
  OrderLookup,
  OrderRequest,
  OrderService,
  PickupOptions,
  PlacedOrder,
} from "@/lib/types";

import type { Database } from "./client";
import { UNIQUE_VIOLATION, violates } from "./errors";
import { enqueueOrderEmail } from "./outbox";
import {
  locations,
  orderItems,
  orderMoves,
  orders,
  serviceTimes,
} from "./schema";
import { REFERENCE_ATTEMPTS, type Transaction } from "./seating";

/**
 * Pickup orders in PostgreSQL.
 *
 * - Pickup times come from `service_times`: a weekday without rows is
 *   closed, and on the others times run from the first seating to the last.
 * - "Today" and the notice a kitchen needs are judged in the location's
 *   timezone.
 * - A time takes `ORDERS_PER_PICKUP_TIME` orders that aren't cancelled,
 *   however many guests order at once: see {@link lockPickupTime}.
 *
 * @param db - Drizzle client: the app's shared one or a test database.
 */
export function createDatabaseOrderService(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
): OrderService {
  return {
    getPickupOptions: (locationId) => readPickupOptions(db, locationId, now()),

    async placeOrder(request) {
      for (let attempt = 1; ; attempt++) {
        try {
          return await db.transaction((tx) => insertOrder(tx, request, now()));
        } catch (error) {
          const referenceTaken = violates(
            error,
            UNIQUE_VIOLATION,
            "orders_reference_unique",
          );
          if (!referenceTaken || attempt >= REFERENCE_ATTEMPTS) throw error;
        }
      }
    },

    async findOrder(lookup) {
      const { order } = await readGuestOrder(db, lookup, now());
      return order;
    },

    cancelOrder: (lookup) =>
      db.transaction((tx) => cancelForGuest(tx, lookup, now())),
  };
}

/**
 * A guest's order, if reference and email both match.
 *
 * @param options.lock - hold the order's row until the transaction ends, so
 *   staff can't move it meanwhile; a move already under way is waited for,
 *   and what it left is read.
 * @throws {OrderError} `order-not-found`.
 */
async function readGuestOrder(
  db: Database | Transaction,
  lookup: OrderLookup,
  current: Date,
  { lock = false }: { lock?: boolean } = {},
): Promise<{ id: string; email: string; order: ManagedOrder }> {
  const query = db
    .select({
      id: orders.id,
      reference: orders.reference,
      status: orders.status,
      locationId: orders.locationId,
      date: orders.pickupDate,
      time: orders.pickupTime,
      guestName: orders.guestName,
      guestEmail: orders.guestEmail,
      timezone: locations.timezone,
    })
    .from(orders)
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .where(
      and(
        eq(orders.reference, lookup.reference),
        sql`lower(${orders.guestEmail}) = lower(${lookup.email})`,
      ),
    );
  const [row] = await (lock ? query.for("update", { of: orders }) : query);
  if (!row) throw new OrderError("order-not-found", ORDER_NOT_FOUND_MESSAGE);

  const { id, guestEmail, timezone, ...rest } = row;
  const time = row.time.slice(0, 5);
  return {
    id,
    email: guestEmail,
    order: {
      ...rest,
      locationId: row.locationId as LocationId,
      time,
      items: await readOrderItems(db, id),
      canCancel: canGuestCancel({ ...row, time }, zonedNow(current, timezone)),
    },
  };
}

/** Cancels an order, records that its guest did, and queues the email. */
async function cancelForGuest(
  tx: Transaction,
  lookup: OrderLookup,
  current: Date,
): Promise<ManagedOrder> {
  const { id, email, order } = await readGuestOrder(tx, lookup, current, {
    lock: true,
  });
  if (!order.canCancel) {
    throw new OrderError("order-closed", ORDER_CLOSED_MESSAGES[order.status]);
  }

  await tx.update(orders).set({ status: "cancelled" }).where(eq(orders.id, id));
  await tx.insert(orderMoves).values({
    orderId: id,
    status: "cancelled",
    byGuest: true,
    movedAt: current,
  });
  const { reference, guestName, locationId, date, time, items } = order;
  await enqueueOrderEmail(tx, {
    kind: "order_cancelled",
    orderId: id,
    recipient: email,
    details: {
      reference,
      guestName,
      locationId,
      date,
      time,
      items: items.map(({ name, quantity }) => ({ name, quantity })),
      cancelledBy: "guest",
    },
  });
  return { ...order, status: "cancelled", canCancel: false };
}

/** An order's dishes, in menu order. */
export async function readOrderItems(
  db: Database | Transaction,
  orderId: string,
): Promise<OrderItem[]> {
  const items = await db
    .select({
      id: orderItems.menuItemId,
      name: orderItems.name,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));
  return inMenuOrder(items);
}

/** Writes an order, its dishes and its confirmation email, if there's room. */
async function insertOrder(
  tx: Transaction,
  request: OrderRequest,
  current: Date,
): Promise<PlacedOrder> {
  const { locationId, date, time, items, guest } = request;
  await lockPickupTime(tx, request);
  // Read after taking the lock, so it counts every order placed before.
  const { days } = await readPickupOptions(tx, locationId, current);
  const day = days.find((option) => option.date === date);
  if (!day?.times.includes(time)) {
    throw new OrderError("time-unavailable", PICKUP_TIME_UNAVAILABLE_MESSAGE);
  }

  const [{ id, reference }] = await tx
    .insert(orders)
    .values({
      locationId,
      reference: generateReference(),
      pickupDate: date,
      pickupTime: time,
      guestName: guest.name,
      guestEmail: guest.email,
      guestPhone: guest.phone,
      notes: guest.notes || null,
      createdAt: current,
    })
    .returning({ id: orders.id, reference: orders.reference });
  await tx.insert(orderItems).values(
    items.map((item) => ({
      orderId: id,
      menuItemId: item.id,
      name: item.name,
      quantity: item.quantity,
    })),
  );
  await enqueueOrderEmail(tx, {
    kind: "order_confirmed",
    orderId: id,
    recipient: guest.email,
    details: {
      reference,
      guestName: guest.name,
      locationId,
      date,
      time,
      items: items.map(({ name, quantity }) => ({ name, quantity })),
    },
  });
  return {
    reference,
    locationId,
    date,
    time,
    items,
    guestName: guest.name,
    guestEmail: guest.email,
  };
}

/**
 * Makes orders for one location and pickup time take turns until the
 * transaction ends, so a burst of them can't all count the orders already
 * there before any of them is written. Orders for other times don't wait.
 */
async function lockPickupTime(
  tx: Transaction,
  {
    locationId,
    date,
    time,
  }: Pick<OrderRequest, "locationId" | "date" | "time">,
) {
  const key = `pickup:${locationId}:${date}:${time}`;
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
  );
}

/** The days and times that can still be ordered for at a location. */
async function readPickupOptions(
  db: Database | Transaction,
  locationId: LocationId,
  current: Date,
): Promise<PickupOptions> {
  const [location] = await db
    .select({ timezone: locations.timezone })
    .from(locations)
    .where(eq(locations.id, locationId));
  if (!location) throw new Error(`Unknown location "${locationId}".`);

  const local = zonedNow(current, location.timezone);
  const dates = pickupDates(local.date);

  const openings = await db
    .select({
      weekday: serviceTimes.weekday,
      first: min(serviceTimes.startTime),
      last: max(serviceTimes.startTime),
    })
    .from(serviceTimes)
    .where(eq(serviceTimes.locationId, locationId))
    .groupBy(serviceTimes.weekday);

  const fullTimes = await db
    .select({ date: orders.pickupDate, time: orders.pickupTime })
    .from(orders)
    .where(
      and(
        eq(orders.locationId, locationId),
        between(orders.pickupDate, dates[0], dates[dates.length - 1]),
        ne(orders.status, "cancelled"),
      ),
    )
    .groupBy(orders.pickupDate, orders.pickupTime)
    .having(gte(count(), ORDERS_PER_PICKUP_TIME));
  const full = new Set(
    fullTimes.map((slot) => `${slot.date} ${slot.time.slice(0, 5)}`),
  );

  const days = dates.flatMap((date) => {
    const weekday = getISODay(parseIsoDate(date)!);
    const opening = openings.find((row) => row.weekday === weekday);
    if (!opening?.first || !opening.last) return []; // closed that day
    const times = pickupTimesBetween(opening.first, opening.last).filter(
      (time) =>
        givesEnoughNotice({ date, time }, local) &&
        !full.has(`${date} ${time}`),
    );
    return times.length > 0 ? [{ date, times }] : [];
  });
  return { today: local.date, days };
}
