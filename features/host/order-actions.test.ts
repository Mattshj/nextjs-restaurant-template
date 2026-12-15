import { beforeEach, describe, expect, it, vi } from "vitest";

import { HostActionError } from "@/lib/host/rules";
import { ORDER_CHANGED_MESSAGE, ORDER_NOT_TODAY_MESSAGE } from "@/lib/orders";

import { moveOrderAction } from "./order-actions";

const host = vi.hoisted(() => ({ setOrderStatus: vi.fn() }));
vi.mock("@/lib/host", () => host);

const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));

const ORDER_ID = "8d3b5c1e-4b8f-4c39-9c51-2f8f6b0a7e21";

function move(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return moveOrderAction({ message: null }, data);
}

beforeEach(() => {
  host.setOrderStatus.mockReset().mockResolvedValue(undefined);
  refresh.mockReset();
});

describe("moveOrderAction", () => {
  it("moves the order on and refreshes the list", async () => {
    await expect(
      move({ orderId: ORDER_ID, from: "placed", to: "ready" }),
    ).resolves.toEqual({ message: null });

    expect(host.setOrderStatus).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      from: "placed",
      to: "ready",
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("says why a move can't be made, and still refreshes", async () => {
    host.setOrderStatus.mockRejectedValue(
      new HostActionError(ORDER_NOT_TODAY_MESSAGE),
    );

    await expect(
      move({ orderId: ORDER_ID, from: "placed", to: "ready" }),
    ).resolves.toEqual({ message: ORDER_NOT_TODAY_MESSAGE });
    expect(refresh).toHaveBeenCalled();
  });

  it.each([
    ["no order", { from: "placed", to: "ready" }],
    ["an unknown status", { orderId: ORDER_ID, from: "lost", to: "ready" }],
    ["an inherited key", { orderId: ORDER_ID, from: "placed", to: "toString" }],
    [
      "going back to placed",
      { orderId: ORDER_ID, from: "ready", to: "placed" },
    ],
  ])("refuses %s", async (_, fields) => {
    await expect(move(fields)).resolves.toEqual({
      message: ORDER_CHANGED_MESSAGE,
    });
    expect(host.setOrderStatus).not.toHaveBeenCalled();
  });

  it("keeps unexpected failures as errors", async () => {
    host.setOrderStatus.mockRejectedValue(new Error("connection lost"));

    await expect(
      move({ orderId: ORDER_ID, from: "placed", to: "ready" }),
    ).rejects.toThrow("connection lost");
  });
});
