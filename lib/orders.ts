import { addDays } from "date-fns";

import { GUEST_PHONE_MAX } from "@/lib/accounts/rules";
import {
  BookingRequestError,
  minutesOfDay,
  minutesToTime,
  parseGuestDetails,
  parseIsoDate,
  parseLocationId,
  parseReference,
  toIsoDate,
  validateGuestDetails,
} from "@/lib/booking";
import { findMenuItem, menuItems, type MenuItem } from "@/lib/data/menu";
import type {
  GuestDetails,
  OrderItem,
  OrderLookup,
  OrderRequest,
  OrderStatus,
} from "@/lib/types";

/** Rules and messages for ordering food for pickup. */

/** Minutes between pickup times. */
export const PICKUP_INTERVAL_MINUTES = 15;

/** Notice the kitchen needs before a pickup time. */
export const PICKUP_NOTICE_MINUTES = 45;

/** How many days ahead guests can order, beyond today. */
export const PICKUP_WINDOW_DAYS = 7;

/**
 * Most orders a location takes for one pickup time, so the kitchen keeps
 * up. A placeholder until the restaurants give real figures. Cancelled
 * orders don't count.
 */
export const ORDERS_PER_PICKUP_TIME = 6;

/** Most of one dish in an order (the `order_items_quantity_range` check). */
export const DISH_QUANTITY_MAX = 10;

/** Most dishes in one order, counting each portion. */
export const ORDER_DISHES_MAX = 30;

/** Orders one client may try to place per window, placed or not. */
export const ORDER_ATTEMPTS_PER_WINDOW = 10;
export const ORDER_ATTEMPT_WINDOW_MINUTES = 60;

/** Where guests find an order again, and cancel it. */
export const MANAGE_ORDER_PATH = "/manage-order";

/** Where staff see a day's pickup orders. */
export const ORDERS_PATH = "/host/orders";

export type OrderErrorCode =
  | "invalid-request"
  | "time-unavailable"
  | "too-many-attempts"
  | "order-not-found"
  | "order-closed";

/**
 * Thrown when an order can't be placed, found or cancelled; the message is
 * for the guest.
 */
export class OrderError extends Error {
  override name = "OrderError";
  constructor(
    readonly code: OrderErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const INVALID_ORDER_MESSAGE = "Invalid order.";
export const BASKET_EMPTY_MESSAGE = "Add at least one dish to your basket.";
export const DISH_UNAVAILABLE_MESSAGE =
  "A dish in your basket can no longer be ordered. Reload the page to update your basket.";
export const DISH_QUANTITY_MESSAGE = `You can order up to ${DISH_QUANTITY_MAX} of one dish.`;
export const ORDER_TOO_LARGE_MESSAGE = `An online order can have up to ${ORDER_DISHES_MAX} dishes.`;
export const PICKUP_TIME_UNAVAILABLE_MESSAGE =
  "That pickup time is no longer available. Please choose another.";
export const TOO_MANY_ORDER_ATTEMPTS_MESSAGE =
  "Too many orders from your connection. Please wait an hour and try again.";
// One message whichever part is wrong, as for bookings, so a reference
// can't be confirmed by trying emails.
export const ORDER_NOT_FOUND_MESSAGE =
  "We couldn't find an order with that reference and email. Check both and try again.";

/** Why a guest can't cancel an order online, by where it is. */
export const ORDER_CLOSED_MESSAGES: Record<OrderStatus, string> = {
  placed: `Your pickup time is less than ${PICKUP_NOTICE_MINUTES} minutes away, so this order can't be cancelled online. Please contact the restaurant.`,
  ready:
    "This order is ready to collect, so it can't be cancelled online. Please contact the restaurant.",
  collected: "This order has been collected.",
  cancelled: "This order has been cancelled.",
};

/** Dishes that can be ordered for pickup, in menu order. */
export const pickupItems: readonly MenuItem[] = menuItems.filter(
  (item) => !item.dineInOnly,
);

/** Finds a dish that can be ordered for pickup, or `undefined`. */
export function findPickupItem(id: unknown): MenuItem | undefined {
  const item = typeof id === "string" ? findMenuItem(id) : undefined;
  return item?.dineInOnly ? undefined : item;
}

/** How many dishes there are altogether, counting each portion. */
export function countDishes(items: readonly { quantity: number }[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

/** Formats a number of dishes, e.g. `1` → `"1 dish"`, `3` → `"3 dishes"`. */
export function formatDishCount(count: number): string {
  return `${count} ${count === 1 ? "dish" : "dishes"}`;
}

/**
 * Puts items in menu order. Dishes since taken off the menu keep their
 * order and go last.
 */
export function inMenuOrder<T extends { id: string }>(
  items: readonly T[],
): T[] {
  const rank = (id: string) => {
    const index = menuItems.findIndex((item) => item.id === id);
    return index === -1 ? menuItems.length : index;
  };
  return [...items].sort((a, b) => rank(a.id) - rank(b.id));
}

/**
 * Pickup times for a day the location is open: every
 * {@link PICKUP_INTERVAL_MINUTES} minutes from its first seating to its
 * last, when the kitchen is certain to be running.
 */
export function pickupTimesBetween(first: string, last: string): string[] {
  const times: string[] = [];
  for (
    let minutes = minutesOfDay(first);
    minutes <= minutesOfDay(last);
    minutes += PICKUP_INTERVAL_MINUTES
  ) {
    times.push(minutesToTime(minutes));
  }
  return times;
}

/** The days guests can order for, from `today` on, as `YYYY-MM-DD`. */
export function pickupDates(today: string): string[] {
  const start = parseIsoDate(today);
  if (!start) throw new RangeError(`Invalid date "${today}".`);
  return Array.from({ length: PICKUP_WINDOW_DAYS + 1 }, (_, offset) =>
    toIsoDate(addDays(start, offset)),
  );
}

/**
 * Whether a pickup time gives the kitchen {@link PICKUP_NOTICE_MINUTES}.
 * Works on the location's wall clock, so notice given late at night counts
 * towards the next day too.
 *
 * @param local - the location's date and minutes since midnight now.
 */
export function givesEnoughNotice(
  pickup: { date: string; time: string },
  local: { date: string; minutes: number },
): boolean {
  const days =
    (Date.parse(`${pickup.date}T00:00:00Z`) -
      Date.parse(`${local.date}T00:00:00Z`)) /
    86_400_000;
  return (
    days * 24 * 60 + minutesOfDay(pickup.time) - local.minutes >=
    PICKUP_NOTICE_MINUTES
  );
}

/**
 * Whether a guest can still cancel an order online: staff haven't moved it
 * on, and the kitchen still has the notice a new order would give it.
 *
 * @param local - the location's date and minutes since midnight now.
 */
export function canGuestCancel(
  order: { status: OrderStatus; date: string; time: string },
  local: { date: string; minutes: number },
): boolean {
  return order.status === "placed" && givesEnoughNotice(order, local);
}

/**
 * Validates the guest's details, in the form and again on the server: the
 * booking form's rules, plus the longest phone number an order keeps.
 */
export function validateOrderGuest(input: GuestDetails) {
  const result = validateGuestDetails(input);
  if (!result.errors.phone && result.details.phone.length > GUEST_PHONE_MAX) {
    result.errors.phone = `Use ${GUEST_PHONE_MAX} characters or fewer.`;
  }
  return result;
}

/**
 * Turns untrusted input (a Server Action argument) into an order. Dishes
 * are looked up by id and named from the menu, so a name sent by a browser
 * is never read. Whether the pickup time is open is the service's to say.
 *
 * @throws {OrderError} `invalid-request`, saying what's wrong.
 */
export function parseOrderRequest(input: unknown): OrderRequest {
  const fields = toRecord(input);
  const locationId = parseLocationId(fields.get("locationId"));
  const date = fields.get("date");
  const time = fields.get("time");
  if (
    !locationId ||
    typeof date !== "string" ||
    !parseIsoDate(date) ||
    typeof time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  ) {
    throw new OrderError("invalid-request", INVALID_ORDER_MESSAGE);
  }
  return {
    locationId,
    date,
    time,
    items: parseOrderItems(fields.get("items")),
    guest: parseOrderGuest(fields.get("guest")),
  };
}

/**
 * Turns untrusted input into an order lookup.
 *
 * @throws {OrderError} `invalid-request` if a field is missing or not text;
 *   `order-not-found` if the reference can't be one, with the same message
 *   as a lookup that finds nothing.
 */
export function parseOrderLookup(input: unknown): OrderLookup {
  const fields = toRecord(input);
  const reference = fields.get("reference");
  const email = fields.get("email");
  if (typeof reference !== "string" || typeof email !== "string") {
    throw new OrderError("invalid-request", INVALID_ORDER_MESSAGE);
  }
  const parsed = parseReference(reference, "PU");
  if (!parsed || !email.trim()) {
    throw new OrderError("order-not-found", ORDER_NOT_FOUND_MESSAGE);
  }
  return { reference: parsed, email: email.trim() };
}

function parseOrderItems(input: unknown): OrderItem[] {
  if (!Array.isArray(input)) {
    throw new OrderError("invalid-request", INVALID_ORDER_MESSAGE);
  }
  if (input.length === 0) {
    throw new OrderError("invalid-request", BASKET_EMPTY_MESSAGE);
  }
  // Before looking anything up, so a huge list costs nothing.
  if (input.length > pickupItems.length) {
    throw new OrderError("invalid-request", ORDER_TOO_LARGE_MESSAGE);
  }

  const items = input.map((entry: unknown): OrderItem => {
    const fields = toRecord(entry);
    const dish = findPickupItem(fields.get("id"));
    const quantity = fields.get("quantity");
    if (!dish) {
      throw new OrderError("invalid-request", DISH_UNAVAILABLE_MESSAGE);
    }
    if (!isDishQuantity(quantity)) {
      throw new OrderError("invalid-request", DISH_QUANTITY_MESSAGE);
    }
    return { id: dish.id, name: dish.name, quantity };
  });
  if (new Set(items.map((item) => item.id)).size !== items.length) {
    throw new OrderError("invalid-request", INVALID_ORDER_MESSAGE);
  }
  if (countDishes(items) > ORDER_DISHES_MAX) {
    throw new OrderError("invalid-request", ORDER_TOO_LARGE_MESSAGE);
  }
  return inMenuOrder(items);
}

/** Whether `value` is a quantity one dish can have in an order. */
export function isDishQuantity(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= 1 &&
    (value as number) <= DISH_QUANTITY_MAX
  );
}

function parseOrderGuest(input: unknown): GuestDetails {
  try {
    const { details, errors } = validateOrderGuest(parseGuestDetails(input));
    if (errors.phone) throw new BookingRequestError(errors.phone);
    return details;
  } catch (error) {
    if (!(error instanceof BookingRequestError)) throw error;
    throw new OrderError("invalid-request", error.message);
  }
}

/** Reads an untrusted object's own fields, each typed `unknown`. */
function toRecord(input: unknown): Map<string, unknown> {
  if (typeof input !== "object" || input === null) {
    throw new OrderError("invalid-request", INVALID_ORDER_MESSAGE);
  }
  return new Map(Object.entries(input));
}

/**
 * An order's reference as people see it, e.g. `"7K3Q9P"` → `"PU-7K3Q9P"`.
 * Not a booking's `HW-`, so staff can tell which one a guest is quoting.
 */
export function formatOrderReference(reference: string): string {
  return `PU-${reference}`;
}

/** Where staff can move an order from each status. It never goes back. */
export const ORDER_MOVES: Record<OrderStatus, readonly OrderMove[]> = {
  placed: ["ready", "cancelled"],
  ready: ["collected", "cancelled"],
  collected: [],
  cancelled: [],
};

/** A status an order is moved to; only a guest places one. */
export type OrderMove = Exclude<OrderStatus, "placed">;

/** Narrows untrusted input (a form's hidden field) to a status, or `null`. */
export function parseOrderStatus(value: unknown): OrderStatus | null {
  return typeof value === "string" && Object.hasOwn(ORDER_MOVES, value)
    ? (value as OrderStatus)
    : null;
}

/** {@link parseOrderStatus}, for a status staff can move an order to. */
export function parseOrderMove(value: unknown): OrderMove | null {
  const status = parseOrderStatus(value);
  return status === "placed" ? null : status;
}

/** Shown to staff when an order can't be moved. */
export const ORDER_CHANGED_MESSAGE =
  "That order has just changed. The list now shows the latest.";
export const ORDER_NOT_TODAY_MESSAGE =
  "An order can only be marked ready or collected from its pickup day.";
