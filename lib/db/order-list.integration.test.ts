import { randomUUID } from "node:crypto";

import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createMemoryMailer } from "@/lib/email/mailer";
import { HostActionError } from "@/lib/host/rules";
import {
  ORDER_CHANGED_MESSAGE,
  ORDER_CLOSED_MESSAGES,
  ORDER_NOT_TODAY_MESSAGE,
  OrderError,
} from "@/lib/orders";
import type { OrderStatus } from "@/lib/types";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { listDayOrders, moveOrder } from "./order-list";
import { createDatabaseOrderService } from "./orders";
import { sendDueEmails } from "./outbox";
import { emailOutbox, locations, orderMoves, orders, staff } from "./schema";
import { seed } from "./seed";

const { db, close } = connectTestDb();

// Tuesday 15 December 2026, 17:00 in Toronto (22:00 UTC).
const NOW = new Date("2026-12-15T22:00:00Z");
const TODAY = "2026-12-15";
const FRIDAY = "2026-12-18";

const service = createDatabaseOrderService(db, { now: () => NOW });
let sam: string;
let jo: string;

beforeAll(async () => {
  await truncateAll(db);
  await seed(db);
  await db.update(locations).set({ timezone: "America/Toronto" });
});

afterAll(async () => {
  await close();
});

beforeEach(async () => {
  await db.delete(orders);
  await db.delete(staff);
  [{ id: sam }, { id: jo }] = await db
    .insert(staff)
    .values([
      { name: "Sam Host", email: "sam.orders@example.com" },
      { name: "Jo Host", email: "jo.orders@example.com" },
    ])
    .returning({ id: staff.id });
});

/** Places an order and returns its id. */
async function place(date = TODAY, time = "18:15", name = "Alex Doe") {
  const { reference } = await service.placeOrder({
    locationId: "downtown",
    date,
    time,
    items: [
      { id: "honey-tart", name: "Burnt honey tart", quantity: 1 },
      { id: "hearth-bread", name: "Hearth bread", quantity: 2 },
    ],
    guest: {
      name,
      email: "alex@example.com",
      phone: "416 555 0199",
      notes: "",
    },
  });
  const [row] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.reference, reference));
  return row.id;
}

const list = (date = TODAY) =>
  listDayOrders(db, { locationId: "downtown", date });

describe("listDayOrders", () => {
  it("lists the day's orders by pickup time, with dishes in menu order", async () => {
    await place(TODAY, "19:00", "Late");
    await place(TODAY, "18:00", "Early");
    await place(FRIDAY, "18:00", "Another day");

    const found = await list();

    expect(found.map((order) => [order.time, order.guestName])).toEqual([
      ["18:00", "Early"],
      ["19:00", "Late"],
    ]);
    expect(found[0]).toMatchObject({
      status: "placed",
      guestPhone: "416 555 0199",
      notes: "",
      movedBy: null,
      cancelledByGuest: false,
      items: [
        { id: "hearth-bread", name: "Hearth bread", quantity: 2 },
        { id: "honey-tart", name: "Burnt honey tart", quantity: 1 },
      ],
    });
    expect(await listDayOrders(db, { locationId: "riverside", date: TODAY })) //
      .toEqual([]);
  });
});

describe("moveOrder", () => {
  const move = (
    orderId: string,
    from: OrderStatus,
    to: Exclude<OrderStatus, "placed">,
    staffId = sam,
  ) => moveOrder(db, { orderId, from, to, staffId, now: NOW });
  const changed = new HostActionError(ORDER_CHANGED_MESSAGE);

  it("takes an order from placed to ready to collected, recording who did each", async () => {
    const id = await place();

    await move(id, "placed", "ready");
    expect(await list()).toMatchObject([
      { status: "ready", movedBy: "Sam Host" },
    ]);
    await move(id, "ready", "collected", jo);
    expect(await list()).toMatchObject([
      { status: "collected", movedBy: "Jo Host" },
    ]);

    expect(
      await db.select().from(orderMoves).orderBy(asc(orderMoves.status)),
    ).toEqual([
      {
        orderId: id,
        status: "ready",
        staffId: sam,
        byGuest: false,
        movedAt: NOW,
      },
      {
        orderId: id,
        status: "collected",
        staffId: jo,
        byGuest: false,
        movedAt: NOW,
      },
    ]);
  });

  it("cancels an order, and queues an email telling the guest", async () => {
    const id = await place(FRIDAY);

    await move(id, "placed", "cancelled");

    expect(await list(FRIDAY)).toMatchObject([
      { status: "cancelled", movedBy: "Sam Host" },
    ]);
    const mailer = createMemoryMailer();
    await sendDueEmails(db, mailer, {
      siteUrl: new URL("https://hearthwick.example"),
      // Queued a moment ago, by PostgreSQL's finer clock: certainly due now.
      now: () => new Date(Date.now() + 1000),
    });
    expect(mailer.sent.map((email) => email.subject).sort()).toEqual([
      "Order cancelled: Hearthwick Downtown, Friday 18 December 2026, 6:15 pm",
      "Order confirmed: Hearthwick Downtown, Friday 18 December 2026, 6:15 pm",
    ]);
    // Sending an order's email leaves its details alone: there's no link.
    const [sent] = await db.select().from(emailOutbox).limit(1);
    expect(sent.details).not.toHaveProperty("url");
  });

  it("only marks an order ready or collected from its pickup day", async () => {
    const id = await place(FRIDAY);

    await expect(move(id, "placed", "ready")).rejects.toThrow(
      new HostActionError(ORDER_NOT_TODAY_MESSAGE),
    );
    expect(await list(FRIDAY)).toMatchObject([{ status: "placed" }]);
    expect(await db.$count(orderMoves)).toBe(0);
  });

  it.each([
    ["placed", "collected"],
    ["collected", "cancelled"],
    ["cancelled", "ready"],
  ] as const)("never goes from %s to %s", async (from, to) => {
    const id = await place();
    await db.update(orders).set({ status: from }).where(eq(orders.id, id));

    await expect(move(id, from, to)).rejects.toThrow(changed);
  });

  it("refuses an order that doesn't exist", async () => {
    for (const id of [randomUUID(), "not-an-id"]) {
      await expect(move(id, "placed", "ready")).rejects.toThrow(changed);
    }
  });

  it("lets one of two hosts moving an order at once win", async () => {
    const id = await place();

    const results = await Promise.allSettled([
      move(id, "placed", "ready", sam),
      move(id, "placed", "cancelled", jo),
    ]);

    const lost = results.filter((result) => result.status === "rejected");
    expect(lost).toHaveLength(1);
    expect(lost[0].reason).toEqual(changed);
    expect(await db.$count(orderMoves)).toBe(1);
  });

  it("shows an order its guest cancelled, and leaves it there", async () => {
    const id = await place(FRIDAY);
    const [{ reference }] = await db.select().from(orders);

    await service.cancelOrder({ reference, email: "alex@example.com" });

    expect(await list(FRIDAY)).toMatchObject([
      { status: "cancelled", movedBy: null, cancelledByGuest: true },
    ]);
    // A host whose list is out of date.
    await expect(move(id, "placed", "cancelled")).rejects.toThrow(changed);
  });

  it("lets either the guest or a host win when both act at once", async () => {
    const id = await place(TODAY, "19:00");
    const [{ reference }] = await db.select().from(orders);

    const results = await Promise.allSettled([
      service.cancelOrder({ reference, email: "alex@example.com" }),
      move(id, "placed", "ready"),
    ]);

    const lost = results.filter((result) => result.status === "rejected");
    expect(lost).toHaveLength(1);
    expect([
      new OrderError("order-closed", ORDER_CLOSED_MESSAGES.ready),
      changed,
    ]).toContainEqual(lost[0].reason);
    expect(await db.$count(orderMoves)).toBe(1);
  });

  it("keeps the move when the staff member's account is removed", async () => {
    const id = await place();
    await move(id, "placed", "ready");

    await db.delete(staff).where(eq(staff.id, sam));

    expect(await list()).toMatchObject([
      { status: "ready", movedBy: null, cancelledByGuest: false },
    ]);
  });
});
