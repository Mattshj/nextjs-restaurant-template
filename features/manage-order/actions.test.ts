import { beforeEach, describe, expect, it, vi } from "vitest";

import { TOO_MANY_MANAGE_ATTEMPTS_MESSAGE } from "@/lib/booking";
import { clientKeyFor } from "@/lib/client-key";
import {
  INVALID_ORDER_MESSAGE,
  ORDER_CLOSED_MESSAGES,
  ORDER_NOT_FOUND_MESSAGE,
  OrderError,
} from "@/lib/orders";
import type { ManagedOrder, OrderService } from "@/lib/types";

import { cancelOrderAction, findOrderAction } from "./actions";

const service = {
  findOrder: vi.fn<OrderService["findOrder"]>(),
  cancelOrder: vi.fn<OrderService["cancelOrder"]>(),
};
const rateLimiter = { consume: vi.fn<(key: string) => Promise<boolean>>() };
vi.mock("@/lib/services", () => ({
  getOrderService: () => service,
  getManageRateLimiter: () => rateLimiter,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));

const SECRET = "test-secret";
const order: ManagedOrder = {
  reference: "7K3Q9P",
  status: "placed",
  locationId: "riverside",
  date: "2026-12-18",
  time: "18:00",
  guestName: "Alex Doe",
  items: [{ id: "honey-tart", name: "Burnt honey tart", quantity: 2 }],
  canCancel: true,
};
const typed = { reference: "pu-7k3q9p", email: " alex@example.com " };

beforeEach(() => {
  vi.stubEnv("CLIENT_KEY_SECRET", SECRET);
  service.findOrder.mockReset().mockResolvedValue(order);
  service.cancelOrder.mockReset().mockResolvedValue(order);
  rateLimiter.consume.mockReset().mockResolvedValue(true);
});

describe.each([
  ["findOrderAction", findOrderAction, service.findOrder],
  ["cancelOrderAction", cancelOrderAction, service.cancelOrder],
])("%s", (_, action, method) => {
  it("passes on the lookup, counting the attempt for this client", async () => {
    await expect(action(typed)).resolves.toEqual({ ok: true, value: order });

    expect(method).toHaveBeenCalledWith({
      reference: "7K3Q9P",
      email: "alex@example.com",
    });
    expect(rateLimiter.consume).toHaveBeenCalledWith(
      clientKeyFor("203.0.113.7", SECRET),
    );
  });

  it("stops a client over the limit before reading any order", async () => {
    rateLimiter.consume.mockResolvedValue(false);

    await expect(action(typed)).resolves.toEqual({
      ok: false,
      error: "too-many-attempts",
      message: TOO_MANY_MANAGE_ATTEMPTS_MESSAGE,
    });
    expect(method).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, "invalid-request", INVALID_ORDER_MESSAGE],
    [
      { reference: "nope", email: "a@b.c" },
      "order-not-found",
      ORDER_NOT_FOUND_MESSAGE,
    ],
  ])(
    "refuses %j without touching the database",
    async (input, error, message) => {
      await expect(action(input)).resolves.toEqual({
        ok: false,
        error,
        message,
      });
      expect(rateLimiter.consume).not.toHaveBeenCalled();
      expect(method).not.toHaveBeenCalled();
    },
  );

  it("returns an expected failure, and throws any other", async () => {
    const message = ORDER_CLOSED_MESSAGES.ready;
    method.mockRejectedValueOnce(new OrderError("order-closed", message));
    await expect(action(typed)).resolves.toEqual({
      ok: false,
      error: "order-closed",
      message,
    });

    method.mockRejectedValueOnce(new Error("connection lost"));
    await expect(action(typed)).rejects.toThrow("connection lost");
  });
});
