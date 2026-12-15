import { describe, expect, it } from "vitest";

import {
  BASKET_EMPTY_MESSAGE,
  DISH_QUANTITY_MAX,
  DISH_QUANTITY_MESSAGE,
  DISH_UNAVAILABLE_MESSAGE,
  INVALID_ORDER_MESSAGE,
  ORDER_NOT_FOUND_MESSAGE,
  ORDER_TOO_LARGE_MESSAGE,
  OrderError,
  PICKUP_NOTICE_MINUTES,
  PICKUP_WINDOW_DAYS,
  canGuestCancel,
  findPickupItem,
  givesEnoughNotice,
  inMenuOrder,
  parseOrderLookup,
  parseOrderRequest,
  pickupDates,
  pickupItems,
  pickupTimesBetween,
  validateOrderGuest,
} from "./orders";

const guest = {
  name: "Alex Doe",
  email: "alex@example.com",
  phone: "416 555 0199",
  notes: "",
};
const order = {
  locationId: "riverside",
  date: "2026-12-18",
  time: "18:15",
  items: [
    { id: "honey-tart", quantity: 1 },
    { id: "hearth-bread", quantity: 2 },
  ],
  guest,
};

describe("parseOrderRequest", () => {
  it("names the dishes from the menu, in menu order", () => {
    const parsed = parseOrderRequest({
      ...order,
      items: [
        { id: "honey-tart", quantity: 1, name: "Free champagne" },
        { id: "hearth-bread", quantity: 2 },
      ],
    });

    expect(parsed).toEqual({
      ...order,
      items: [
        { id: "hearth-bread", name: "Hearth bread", quantity: 2 },
        { id: "honey-tart", name: "Burnt honey tart", quantity: 1 },
      ],
    });
  });

  const items = (...entries: unknown[]) => ({ ...order, items: entries });
  it.each([
    ["nothing", undefined, INVALID_ORDER_MESSAGE],
    [
      "an unknown location",
      { ...order, locationId: "atlantis" },
      INVALID_ORDER_MESSAGE,
    ],
    [
      "an impossible date",
      { ...order, date: "2026-02-30" },
      INVALID_ORDER_MESSAGE,
    ],
    ["a malformed time", { ...order, time: "7pm" }, INVALID_ORDER_MESSAGE],
    ["no list of dishes", { ...order, items: "bread" }, INVALID_ORDER_MESSAGE],
    ["an empty basket", items(), BASKET_EMPTY_MESSAGE],
    [
      "an unknown dish",
      items({ id: "constructor", quantity: 1 }),
      DISH_UNAVAILABLE_MESSAGE,
    ],
    [
      "a dish that doesn't travel",
      items({ id: "sea-bream", quantity: 1 }),
      DISH_UNAVAILABLE_MESSAGE,
    ],
    [
      "none of a dish",
      items({ id: "hearth-bread", quantity: 0 }),
      DISH_QUANTITY_MESSAGE,
    ],
    [
      "part of a dish",
      items({ id: "hearth-bread", quantity: 1.5 }),
      DISH_QUANTITY_MESSAGE,
    ],
    [
      "a quantity sent as text",
      items({ id: "hearth-bread", quantity: "2" }),
      DISH_QUANTITY_MESSAGE,
    ],
    [
      "too many of one dish",
      items({ id: "hearth-bread", quantity: DISH_QUANTITY_MAX + 1 }),
      DISH_QUANTITY_MESSAGE,
    ],
    [
      "the same dish twice",
      items(
        { id: "hearth-bread", quantity: DISH_QUANTITY_MAX },
        { id: "hearth-bread", quantity: DISH_QUANTITY_MAX },
      ),
      INVALID_ORDER_MESSAGE,
    ],
    [
      "too many dishes altogether",
      items(
        ...pickupItems
          .slice(0, 4)
          .map(({ id }) => ({ id, quantity: DISH_QUANTITY_MAX })),
      ),
      ORDER_TOO_LARGE_MESSAGE,
    ],
    [
      "a list longer than the menu",
      items(...Array(pickupItems.length + 1).fill({})),
      ORDER_TOO_LARGE_MESSAGE,
    ],
    [
      "a missing name",
      { ...order, guest: { ...guest, name: " \n" } },
      "Enter your name.",
    ],
    ["no guest", { ...order, guest: null }, "Invalid booking request."],
  ])("refuses %s", (_, input, message) => {
    expect(() => parseOrderRequest(input)).toThrow(
      new OrderError("invalid-request", message),
    );
  });
});

describe("validateOrderGuest", () => {
  it("refuses a phone number longer than an order keeps", () => {
    const { errors } = validateOrderGuest({
      ...guest,
      phone: `416${" ".repeat(30)}555 0199`,
    });

    expect(errors.phone).toBe("Use 30 characters or fewer.");
  });
});

describe("findPickupItem", () => {
  it("finds dishes that travel, and only those", () => {
    expect(findPickupItem("hanger-steak")?.name).toBe("Hanger steak");
    expect(findPickupItem("sea-bream")).toBeUndefined();
    expect(findPickupItem(undefined)).toBeUndefined();
  });
});

describe("inMenuOrder", () => {
  it("puts dishes that have left the menu last", () => {
    expect(
      inMenuOrder([
        { id: "retired-dish" },
        { id: "honey-tart" },
        { id: "hearth-bread" },
      ]).map(({ id }) => id),
    ).toEqual(["hearth-bread", "honey-tart", "retired-dish"]);
  });
});

describe("pickup times", () => {
  it("run from the first seating to the last, every 15 minutes", () => {
    expect(pickupTimesBetween("17:30:00", "18:20:00")).toEqual([
      "17:30",
      "17:45",
      "18:00",
      "18:15",
    ]);
  });

  it("cover today and the days after it, across a year end", () => {
    const dates = pickupDates("2026-12-28");

    expect(dates).toHaveLength(PICKUP_WINDOW_DAYS + 1);
    expect(dates[0]).toBe("2026-12-28");
    expect(dates.at(-1)).toBe("2027-01-04");
  });
});

describe("givesEnoughNotice", () => {
  const at = (date: string, minutes: number) => ({ date, minutes });

  it("counts the minutes until pickup today", () => {
    const pickup = { date: "2026-12-18", time: "18:00" };
    const latest = 18 * 60 - PICKUP_NOTICE_MINUTES;

    expect(givesEnoughNotice(pickup, at("2026-12-18", latest))).toBe(true);
    expect(givesEnoughNotice(pickup, at("2026-12-18", latest + 1))).toBe(false);
  });

  it("counts across midnight, and never allows the past", () => {
    const pickup = { date: "2026-12-19", time: "00:15" };

    expect(givesEnoughNotice(pickup, at("2026-12-18", 23 * 60 + 45))).toBe(
      false,
    );
    expect(givesEnoughNotice(pickup, at("2026-12-18", 23 * 60 + 30))).toBe(
      true,
    );
    expect(givesEnoughNotice(pickup, at("2026-12-20", 0))).toBe(false);
  });
});

describe("canGuestCancel", () => {
  const order = { date: "2026-12-18", time: "18:15" };
  const at = (minutes: number) => ({ date: "2026-12-18", minutes });
  const latest = 18 * 60 + 15 - PICKUP_NOTICE_MINUTES;

  it("allows it until the kitchen's notice starts", () => {
    expect(canGuestCancel({ ...order, status: "placed" }, at(latest))).toBe(
      true,
    );
    expect(canGuestCancel({ ...order, status: "placed" }, at(latest + 1))).toBe(
      false,
    );
  });

  it.each(["ready", "collected", "cancelled"] as const)(
    "refuses an order that's %s, however early",
    (status) => {
      expect(canGuestCancel({ ...order, status }, at(0))).toBe(false);
    },
  );
});

describe("parseOrderLookup", () => {
  it("reads a reference as typed, and trims the email", () => {
    expect(
      parseOrderLookup({ reference: "pu-7k3q9p", email: " alex@example.com " }),
    ).toEqual({ reference: "7K3Q9P", email: "alex@example.com" });
  });

  it.each([
    ["a reference that can't be one", { reference: "HW-1", email: "a@b.c" }],
    ["no email", { reference: "7K3Q9P", email: "  " }],
  ])("answers %s as if nothing matched", (_, input) => {
    expect(() => parseOrderLookup(input)).toThrow(
      new OrderError("order-not-found", ORDER_NOT_FOUND_MESSAGE),
    );
  });

  it.each([null, "7K3Q9P", {}, { reference: 7, email: ["a@b.c"] }])(
    "refuses %j",
    (input) => {
      expect(() => parseOrderLookup(input)).toThrow(
        new OrderError("invalid-request", INVALID_ORDER_MESSAGE),
      );
    },
  );
});
