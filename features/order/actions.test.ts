import { beforeEach, describe, expect, it, vi } from "vitest";

import { clientKeyFor } from "@/lib/client-key";
import {
  DISH_UNAVAILABLE_MESSAGE,
  OrderError,
  PICKUP_TIME_UNAVAILABLE_MESSAGE,
  TOO_MANY_ORDER_ATTEMPTS_MESSAGE,
} from "@/lib/orders";
import type { OrderService, PlacedOrder } from "@/lib/types";

import { getPickupOptionsAction, placeOrderAction } from "./actions";

const service = {
  getPickupOptions: vi.fn<OrderService["getPickupOptions"]>(),
  placeOrder: vi.fn<OrderService["placeOrder"]>(),
};
const rateLimiter = { consume: vi.fn<(key: string) => Promise<boolean>>() };
vi.mock("@/lib/services", () => ({
  getOrderService: () => service,
  getOrderRateLimiter: () => rateLimiter,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));

const SECRET = "test-secret";

const options = {
  today: "2026-12-16",
  days: [{ date: "2026-12-16", times: ["18:00"] }],
};
const order = {
  locationId: "riverside",
  date: "2026-12-16",
  time: "18:00",
  items: [{ id: "honey-tart", quantity: 2 }],
  guest: {
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "416 555 0199",
    notes: "",
  },
};
const placed: PlacedOrder = {
  reference: "7K3Q9P",
  locationId: "riverside",
  date: "2026-12-16",
  time: "18:00",
  items: [{ id: "honey-tart", name: "Burnt honey tart", quantity: 2 }],
  guestName: "Alex Doe",
  guestEmail: "alex@example.com",
};

beforeEach(() => {
  vi.stubEnv("CLIENT_KEY_SECRET", SECRET);
  service.getPickupOptions.mockReset().mockResolvedValue(options);
  service.placeOrder.mockReset().mockResolvedValue(placed);
  rateLimiter.consume.mockReset().mockResolvedValue(true);
});

describe("getPickupOptionsAction", () => {
  it("returns a location's pickup times", async () => {
    await expect(getPickupOptionsAction("riverside")).resolves.toEqual({
      ok: true,
      value: options,
    });
    expect(service.getPickupOptions).toHaveBeenCalledWith("riverside");
  });

  it.each([undefined, "nowhere", { id: "riverside" }])(
    "rejects %s as a location",
    async (location) => {
      await expect(getPickupOptionsAction(location)).resolves.toMatchObject({
        ok: false,
        error: "invalid-request",
      });
      expect(service.getPickupOptions).not.toHaveBeenCalled();
    },
  );
});

describe("placeOrderAction", () => {
  it("places the order, with dish names from the menu", async () => {
    await expect(
      placeOrderAction({
        ...order,
        items: [{ id: "honey-tart", quantity: 2, name: "Free lunch" }],
      }),
    ).resolves.toEqual({ ok: true, value: placed });

    const request = service.placeOrder.mock.calls[0][0];
    expect(JSON.stringify(request)).not.toContain("Free lunch");
    expect(request).toMatchObject({
      items: [{ id: "honey-tart", quantity: 2 }],
    });
  });

  it("counts the attempt towards the client's limit, by hashed address", async () => {
    await placeOrderAction(order);

    expect(rateLimiter.consume).toHaveBeenCalledWith(
      clientKeyFor("203.0.113.7", SECRET),
    );
  });

  it("refuses a client over the limit", async () => {
    rateLimiter.consume.mockResolvedValue(false);

    await expect(placeOrderAction(order)).resolves.toEqual({
      ok: false,
      error: "too-many-attempts",
      message: TOO_MANY_ORDER_ATTEMPTS_MESSAGE,
    });
    expect(service.placeOrder).not.toHaveBeenCalled();
  });

  it("refuses a dish that isn't sold for pickup, before using up an attempt", async () => {
    await expect(
      placeOrderAction({
        ...order,
        items: [{ id: "grilled-prawns", quantity: 1 }],
      }),
    ).resolves.toEqual({
      ok: false,
      error: "invalid-request",
      message: DISH_UNAVAILABLE_MESSAGE,
    });
    expect(rateLimiter.consume).not.toHaveBeenCalled();
  });

  it("returns a full pickup time as a value", async () => {
    service.placeOrder.mockRejectedValue(
      new OrderError("time-unavailable", PICKUP_TIME_UNAVAILABLE_MESSAGE),
    );

    await expect(placeOrderAction(order)).resolves.toEqual({
      ok: false,
      error: "time-unavailable",
      message: PICKUP_TIME_UNAVAILABLE_MESSAGE,
    });
  });

  it("keeps unexpected failures as errors", async () => {
    service.placeOrder.mockRejectedValue(new Error("connection lost"));

    await expect(placeOrderAction(order)).rejects.toThrow("connection lost");
  });
});
