import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  ORDERS_PER_PICKUP_TIME,
  ORDER_CLOSED_MESSAGES,
  ORDER_NOT_FOUND_MESSAGE,
  OrderError,
  PICKUP_TIME_UNAVAILABLE_MESSAGE,
  PICKUP_WINDOW_DAYS,
} from "@/lib/orders";
import type { OrderRequest, OrderStatus } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { violates } from "./errors";
import { createDatabaseOrderService } from "./orders";
import {
  emailOutbox,
  locations,
  orderItems,
  orderMoves,
  orders,
  serviceTimes,
  staff,
} from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

// Tuesday 15 December 2026, 17:00 in Toronto (22:00 UTC).
const NOW = new Date("2026-12-15T22:00:00Z");
const TODAY = "2026-12-15";
const FRIDAY = "2026-12-18";
const MONDAY = "2026-12-21";

const serviceAt = (now: Date) =>
  createDatabaseOrderService(db, { now: () => now });
const service = serviceAt(NOW);

const order: OrderRequest = {
  locationId: "downtown",
  date: FRIDAY,
  time: "18:15",
  items: [
    { id: "hearth-bread", name: "Hearth bread", quantity: 2 },
    { id: "honey-tart", name: "Burnt honey tart", quantity: 1 },
  ],
  guest: {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "416 555 0199",
    notes: "Allergic to sesame",
  },
};

const refused = new OrderError(
  "time-unavailable",
  PICKUP_TIME_UNAVAILABLE_MESSAGE,
);

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
  // A fixed zone keeps "today" independent of the machine running the tests.
  await db.update(locations).set({ timezone: "America/Toronto" });
});

afterAll(async () => {
  await close();
});

beforeEach(async () => {
  await db.delete(orders);
});

async function timesOn(date: string, at = service) {
  const { days } = await at.getPickupOptions("downtown");
  return days.find((day) => day.date === date)?.times ?? [];
}

describe("getPickupOptions", () => {
  it("offers today with notice, then each day of the window", async () => {
    const { today, days } = await service.getPickupOptions("downtown");

    expect(today).toBe(TODAY);
    expect(days).toHaveLength(PICKUP_WINDOW_DAYS + 1);
    // 17:00 plus 45 minutes' notice.
    expect(days[0].times[0]).toBe("17:45");
    // The seed's first and last seatings.
    expect(days[1].times[0]).toBe("17:30");
    expect(days[1].times.at(-1)).toBe("21:00");
  });

  it("takes today from the location's timezone, and drops it once it's too late", async () => {
    // 02:30 UTC on the 16th is still 21:30 on the 15th in Toronto.
    const { today, days } = await serviceAt(
      new Date("2026-12-16T02:30:00Z"),
    ).getPickupOptions("downtown");

    expect(today).toBe(TODAY);
    expect(days[0].date).toBe("2026-12-16");
  });

  it("leaves out the days a location is closed", async () => {
    const { days } = await service.getPickupOptions("old-town");

    expect(days.map((day) => day.date)).not.toContain(MONDAY);
    expect(days).toHaveLength(PICKUP_WINDOW_DAYS);
  });
});

describe("findOrder and cancelOrder", () => {
  const EMAIL = order.guest.email;
  const notFound = new OrderError("order-not-found", ORDER_NOT_FOUND_MESSAGE);
  const closed = (status: OrderStatus) =>
    new OrderError("order-closed", ORDER_CLOSED_MESSAGES[status]);

  it("finds an order by its reference and email, in any case", async () => {
    const { reference } = await service.placeOrder(order);

    await expect(
      service.findOrder({ reference, email: "ALEX@example.com" }),
    ).resolves.toEqual({
      reference,
      status: "placed",
      locationId: "downtown",
      date: FRIDAY,
      time: "18:15",
      guestName: "Alex Doe",
      items: order.items,
      canCancel: true,
    });
  });

  it("gives one answer whichever part is wrong, and cancels nothing", async () => {
    const { reference } = await service.placeOrder(order);

    for (const lookup of [
      { reference, email: "someone@example.com" },
      { reference: "222222", email: EMAIL },
    ]) {
      await expect(service.findOrder(lookup)).rejects.toThrow(notFound);
      await expect(service.cancelOrder(lookup)).rejects.toThrow(notFound);
    }
    expect(await db.select().from(orders)).toMatchObject([
      { status: "placed" },
    ]);
  });

  it("cancels an order, recording the guest and queuing their email", async () => {
    const { reference } = await service.placeOrder(order);

    await expect(
      service.cancelOrder({ reference, email: EMAIL }),
    ).resolves.toMatchObject({
      reference,
      status: "cancelled",
      canCancel: false,
    });

    expect(await db.select().from(orderMoves)).toMatchObject([
      { status: "cancelled", byGuest: true, staffId: null, movedAt: NOW },
    ]);
    expect(
      await db
        .select()
        .from(emailOutbox)
        .where(eq(emailOutbox.kind, "order_cancelled")),
    ).toMatchObject([
      { recipient: EMAIL, details: { reference, cancelledBy: "guest" } },
    ]);
    await expect(
      service.cancelOrder({ reference, email: EMAIL }),
    ).rejects.toThrow(closed("cancelled"));
  });

  it("gives the pickup time back", async () => {
    const placed = [];
    for (let count = 0; count < ORDERS_PER_PICKUP_TIME; count++) {
      placed.push(await service.placeOrder(order));
    }
    expect(await timesOn(FRIDAY)).not.toContain(order.time);

    await service.cancelOrder({ reference: placed[0].reference, email: EMAIL });

    expect(await timesOn(FRIDAY)).toContain(order.time);
  });

  it("stops 45 minutes before pickup, by the location's clock", async () => {
    const { reference } = await service.placeOrder({
      ...order,
      date: TODAY,
      time: "18:15",
    });
    const lookup = { reference, email: EMAIL };
    // 17:31 in Toronto.
    const late = serviceAt(new Date("2026-12-15T22:31:00Z"));

    await expect(late.findOrder(lookup)).resolves.toMatchObject({
      status: "placed",
      canCancel: false,
    });
    await expect(late.cancelOrder(lookup)).rejects.toThrow(closed("placed"));
    // 17:30.
    await expect(
      serviceAt(new Date("2026-12-15T22:30:00Z")).cancelOrder(lookup),
    ).resolves.toMatchObject({ status: "cancelled" });
  });

  it.each(["ready", "collected"] as const)(
    "refuses once staff have marked it %s",
    async (status) => {
      const { reference } = await service.placeOrder(order);
      await db.update(orders).set({ status });

      await expect(
        service.cancelOrder({ reference, email: EMAIL }),
      ).rejects.toThrow(closed(status));
      expect(await db.$count(orderMoves)).toBe(0);
    },
  );
});

describe("placeOrder", () => {
  it("stores the order with its dishes as named, and queues the email", async () => {
    const placed = await service.placeOrder(order);

    expect(placed).toMatchObject({
      reference: expect.stringMatching(/^[2-9A-HJ-NP-Z]{6}$/),
      locationId: "downtown",
      date: FRIDAY,
      time: "18:15",
      items: order.items,
      guestName: "Alex Doe",
    });
    const [row] = await db.select().from(orders);
    expect(row).toMatchObject({
      reference: placed.reference,
      status: "placed",
      pickupDate: FRIDAY,
      pickupTime: "18:15:00",
      notes: "Allergic to sesame",
    });
    const items = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, row.id));
    expect(items).toEqual(
      expect.arrayContaining([
        {
          orderId: row.id,
          menuItemId: "hearth-bread",
          name: "Hearth bread",
          quantity: 2,
        },
      ]),
    );
    expect(items).toHaveLength(2);
    expect(await db.select().from(emailOutbox)).toMatchObject([
      {
        kind: "order_confirmed",
        orderId: row.id,
        bookingId: null,
        recipient: "alex@example.com",
        status: "pending",
        details: {
          reference: placed.reference,
          date: FRIDAY,
          time: "18:15",
          items: [
            { name: "Hearth bread", quantity: 2 },
            { name: "Burnt honey tart", quantity: 1 },
          ],
        },
      },
    ]);
  });

  it.each([
    ["a time without enough notice", { date: TODAY, time: "17:30" }],
    ["a time between two pickup times", { time: "18:10" }],
    ["a time before the kitchen opens", { time: "12:00" }],
    ["a past day", { date: "2026-12-14" }],
    ["a day beyond the window", { date: "2026-12-23" }],
    ["a closed day", { locationId: "old-town", date: MONDAY }],
  ] as const)("refuses %s, and writes nothing", async (_, change) => {
    await expect(service.placeOrder({ ...order, ...change })).rejects.toThrow(
      refused,
    );

    expect(await db.$count(orders)).toBe(0);
    expect(await db.$count(emailOutbox)).toBe(0);
  });

  it("never takes more orders than the cap when guests order at once", async () => {
    const extra = 8;
    // Open every connection first: while they are still connecting, the
    // orders would queue on the few that are ready instead of racing.
    await Promise.all(
      Array.from({ length: 10 }, () => db.execute(sql`select pg_sleep(0.1)`)),
    );
    const results = await Promise.allSettled(
      Array.from({ length: ORDERS_PER_PICKUP_TIME + extra }, (_, i) =>
        service.placeOrder({
          ...order,
          guest: { ...order.guest, email: `guest${i}@example.com` },
        }),
      ),
    );

    const lost = results.filter((result) => result.status === "rejected");
    expect(lost).toHaveLength(extra);
    for (const { reason } of lost) expect(reason).toEqual(refused);
    expect(await db.$count(orders)).toBe(ORDERS_PER_PICKUP_TIME);
    // Only the guests who got in are emailed.
    expect(await db.$count(emailOutbox)).toBe(ORDERS_PER_PICKUP_TIME);
    expect(await timesOn(FRIDAY)).not.toContain("18:15");
  });

  it("caps each time and location on its own, and reopens after a cancellation", async () => {
    for (let i = 0; i < ORDERS_PER_PICKUP_TIME; i++) {
      await service.placeOrder(order);
    }
    await expect(service.placeOrder(order)).rejects.toThrow(refused);

    await service.placeOrder({ ...order, time: "18:30" });
    await service.placeOrder({ ...order, locationId: "riverside" });

    const [first] = await db
      .select()
      .from(orders)
      .where(eq(orders.pickupTime, "18:15"))
      .limit(1);
    await db
      .update(orders)
      .set({ status: "cancelled" })
      .where(eq(orders.id, first.id));
    expect(await timesOn(FRIDAY)).toContain("18:15");
    await service.placeOrder(order);
  });

  it("follows the location's own hours", async () => {
    await db
      .transaction(async (tx) => {
        await tx
          .delete(serviceTimes)
          .where(eq(serviceTimes.startTime, "21:00"));
        const { days } = await createDatabaseOrderService(
          tx as unknown as typeof db,
          { now: () => NOW },
        ).getPickupOptions("downtown");
        expect(days[1].times.at(-1)).toBe("20:15");
        tx.rollback();
      })
      .catch((error: Error) => {
        if (error.message !== "Rollback") throw error;
      });
  });
});

describe("constraints", () => {
  const CHECK_VIOLATION = "23514";
  const breaks = (constraint: string) => (error: unknown) =>
    violates(error, CHECK_VIOLATION, constraint);

  let references = 0;
  const row = () => ({
    locationId: "downtown",
    reference: `REF${++references}`,
    pickupDate: FRIDAY,
    pickupTime: "18:15",
    guestName: "Alex Doe",
    guestEmail: "alex@example.com",
    guestPhone: "416 555 0199",
  });

  it.each([
    ["guestName", "orders_guest_name_length", 100],
    ["guestEmail", "orders_guest_email_length", 254],
    ["guestPhone", "orders_guest_phone_length", 30],
    ["notes", "orders_notes_length", 500],
  ])("refuse a blank or overlong %s", async (column, constraint, longest) => {
    for (const value of ["", " \n\t", "x".repeat(longest + 1)]) {
      await expect(
        db.insert(orders).values({ ...row(), [column]: value }),
      ).rejects.toSatisfy(breaks(constraint));
    }
    await db.insert(orders).values({ ...row(), [column]: "x".repeat(longest) });
  });

  it.each(["guestName", "guestEmail", "guestPhone", "reference"])(
    "refuse an order without a %s",
    async (column) => {
      await expect(
        db.insert(orders).values({ ...row(), [column]: null }),
      ).rejects.toThrow();
    },
  );

  it("start an order as placed, and know no other statuses", async () => {
    const [inserted] = await db.insert(orders).values(row()).returning();

    expect(inserted).toMatchObject({ status: "placed", notes: null });
    await expect(
      db.insert(orders).values({ ...row(), status: "eaten" as "placed" }),
    ).rejects.toThrow();
  });

  it("never share a reference", async () => {
    const first = row();
    await db.insert(orders).values(first);

    await expect(db.insert(orders).values(first)).rejects.toThrow();
  });

  describe("on an order's dishes and moves", () => {
    let orderId: string;
    const item = () => ({
      orderId,
      menuItemId: "hearth-bread",
      name: "Hearth bread",
      quantity: 1,
    });

    beforeEach(async () => {
      [{ id: orderId }] = await db
        .insert(orders)
        .values(row())
        .returning({ id: orders.id });
    });

    it("keep quantities between 1 and 10", async () => {
      for (const quantity of [0, -1, 11]) {
        await expect(
          db.insert(orderItems).values({ ...item(), quantity }),
        ).rejects.toSatisfy(breaks("order_items_quantity_range"));
      }
      await db.insert(orderItems).values({ ...item(), quantity: 10 });
    });

    it.each([
      ["menuItemId", "order_items_menu_item_id_length"],
      ["name", "order_items_name_length"],
    ])("refuse a blank or overlong %s", async (column, constraint) => {
      for (const value of ["", "\n ", "x".repeat(101)]) {
        await expect(
          db.insert(orderItems).values({ ...item(), [column]: value }),
        ).rejects.toSatisfy(breaks(constraint));
      }
    });

    it("list each dish once", async () => {
      await db.insert(orderItems).values(item());

      await expect(db.insert(orderItems).values(item())).rejects.toThrow();
    });

    it("record each move once, and never placing as one", async () => {
      await expect(
        db.insert(orderMoves).values({ orderId, status: "placed" }),
      ).rejects.toSatisfy(breaks("order_moves_not_placed"));
      await db.insert(orderMoves).values({ orderId, status: "ready" });
      await expect(
        db.insert(orderMoves).values({ orderId, status: "ready" }),
      ).rejects.toThrow();
    });

    it("let a guest cancel, and make no other move", async () => {
      const byGuest = { orderId, byGuest: true };
      await expect(
        db.insert(orderMoves).values({ ...byGuest, status: "ready" }),
      ).rejects.toSatisfy(breaks("order_moves_by_guest"));
      const [{ id: staffId }] = await db
        .insert(staff)
        .values({ name: "Sam Host", email: "sam.moves@example.com" })
        .returning({ id: staff.id });
      await expect(
        db
          .insert(orderMoves)
          .values({ ...byGuest, status: "cancelled", staffId }),
      ).rejects.toSatisfy(breaks("order_moves_by_guest"));
      await db.delete(staff);
      await db.insert(orderMoves).values({ ...byGuest, status: "cancelled" });
    });

    it("name the order on its emails, and only on those", async () => {
      const email = { recipient: "alex@example.com", details: {} as never };

      await expect(
        db.insert(emailOutbox).values({ ...email, kind: "order_confirmed" }),
      ).rejects.toSatisfy(breaks("email_outbox_order_kind"));
      await expect(
        db
          .insert(emailOutbox)
          .values({ ...email, kind: "account_exists", orderId }),
      ).rejects.toSatisfy(breaks("email_outbox_order_kind"));
    });

    it("take an order's dishes, moves and emails with it", async () => {
      await db.insert(orderItems).values(item());
      await db.insert(orderMoves).values({ orderId, status: "ready" });
      await db.insert(emailOutbox).values({
        kind: "order_confirmed",
        orderId,
        recipient: "alex@example.com",
        details: {} as never,
      });

      await db.delete(orders).where(eq(orders.id, orderId));

      for (const table of [orderItems, orderMoves, emailOutbox]) {
        expect(await db.$count(table)).toBe(0);
      }
    });
  });
});
