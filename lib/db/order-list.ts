import { and, asc, eq, inArray } from "drizzle-orm";

import { zonedNow } from "@/lib/booking";
import { HostActionError } from "@/lib/host/rules";
import {
  ORDER_CHANGED_MESSAGE,
  ORDER_MOVES,
  ORDER_NOT_TODAY_MESSAGE,
  inMenuOrder,
  type OrderMove,
} from "@/lib/orders";
import type { DayOrder, LocationId, OrderStatus } from "@/lib/types";

import type { Database } from "./client";
import { enqueueOrderEmail } from "./outbox";
import { locations, orderItems, orderMoves, orders, staff } from "./schema";

/*
 * Queries behind the staff's list of pickup orders. They return guests'
 * contact details, so only the staff data access layer (lib/host) calls
 * them, after checking who is signed in.
 */

/**
 * Every order for pickup at a location on a date, by pickup time then when
 * it was placed, with its dishes in menu order and the staff member behind
 * its latest move. Two queries, however many orders there are.
 */
export async function listDayOrders(
  db: Database,
  { locationId, date }: { locationId: LocationId; date: string },
): Promise<DayOrder[]> {
  const rows = await db
    .select({
      id: orders.id,
      reference: orders.reference,
      status: orders.status,
      time: orders.pickupTime,
      guestName: orders.guestName,
      guestPhone: orders.guestPhone,
      notes: orders.notes,
      movedBy: staff.name,
    })
    .from(orders)
    // An order reaches each status once, so this matches at most one move.
    .leftJoin(
      orderMoves,
      and(
        eq(orderMoves.orderId, orders.id),
        eq(orderMoves.status, orders.status),
      ),
    )
    .leftJoin(staff, eq(staff.id, orderMoves.staffId))
    .where(and(eq(orders.locationId, locationId), eq(orders.pickupDate, date)))
    .orderBy(asc(orders.pickupTime), asc(orders.createdAt), asc(orders.id));
  if (rows.length === 0) return [];

  const items = await db
    .select({
      orderId: orderItems.orderId,
      id: orderItems.menuItemId,
      name: orderItems.name,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(
      inArray(
        orderItems.orderId,
        rows.map((row) => row.id),
      ),
    );

  return rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    status: row.status,
    time: row.time.slice(0, 5),
    guestName: row.guestName,
    guestPhone: row.guestPhone,
    notes: row.notes ?? "",
    items: inMenuOrder(
      items
        .filter((item) => item.orderId === row.id)
        .map(({ id, name, quantity }) => ({ id, name, quantity })),
    ),
    movedBy: row.movedBy,
  }));
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Moves an order on: placed to ready to collected, or cancelled before
 * it's collected.
 *
 * - It can only be ready or collected from its pickup day, in the
 *   location's timezone; it can be cancelled before then.
 * - The update only applies while the order is still as the host saw it
 *   (`from`), so two hosts can't move it at once.
 * - The move is recorded with who made it, in the same transaction, and so
 *   is the email telling the guest their order was cancelled.
 *
 * @throws {HostActionError} saying why, if it can't be done.
 */
export async function moveOrder(
  db: Database,
  {
    orderId,
    from,
    to,
    staffId,
    now = new Date(),
  }: {
    orderId: string;
    /** The status the host saw. */
    from: OrderStatus;
    to: OrderMove;
    staffId: string;
    now?: Date;
  },
): Promise<void> {
  if (!UUID_PATTERN.test(orderId) || !ORDER_MOVES[from].includes(to)) {
    throw new HostActionError(ORDER_CHANGED_MESSAGE);
  }
  await db.transaction(async (tx) => {
    const [order] = await tx
      .update(orders)
      .set({ status: to })
      .from(locations)
      .where(
        and(
          eq(orders.id, orderId),
          eq(orders.status, from),
          eq(locations.id, orders.locationId),
        ),
      )
      .returning({
        reference: orders.reference,
        locationId: orders.locationId,
        date: orders.pickupDate,
        time: orders.pickupTime,
        guestName: orders.guestName,
        guestEmail: orders.guestEmail,
        timezone: locations.timezone,
      });
    if (!order) throw new HostActionError(ORDER_CHANGED_MESSAGE);
    // Throwing rolls the update back.
    if (to !== "cancelled" && order.date > zonedNow(now, order.timezone).date) {
      throw new HostActionError(ORDER_NOT_TODAY_MESSAGE);
    }

    await tx
      .insert(orderMoves)
      .values({ orderId, status: to, staffId, movedAt: now });
    if (to === "cancelled") {
      const items = await tx
        .select({
          id: orderItems.menuItemId,
          name: orderItems.name,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId));
      await enqueueOrderEmail(tx, {
        kind: "order_cancelled",
        orderId,
        recipient: order.guestEmail,
        details: {
          reference: order.reference,
          guestName: order.guestName,
          locationId: order.locationId,
          date: order.date,
          time: order.time.slice(0, 5),
          items: inMenuOrder(items).map(({ name, quantity }) => ({
            name,
            quantity,
          })),
        },
      });
    }
  });
}
