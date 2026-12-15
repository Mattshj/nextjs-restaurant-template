import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ORDER_REQUEST_FAILED_MESSAGE } from "@/features/order/action-result";
import { ORDER_CLOSED_MESSAGES, ORDER_NOT_FOUND_MESSAGE } from "@/lib/orders";
import type { ManagedOrder } from "@/lib/types";

import { ManageOrder, ORDER_CANCELLED_NOTICE } from "./manage-order";

// The component imports the Server Actions module; tests inject their own.
vi.mock("./actions", () => ({
  findOrderAction: vi.fn(),
  cancelOrderAction: vi.fn(),
}));

const placed: ManagedOrder = {
  reference: "7K3Q9P",
  status: "placed",
  locationId: "old-town",
  date: "2026-12-18",
  time: "18:15",
  guestName: "Alex Doe",
  items: [
    { id: "hearth-bread", name: "Hearth bread", quantity: 2 },
    { id: "honey-tart", name: "Burnt honey tart", quantity: 1 },
  ],
  canCancel: true,
};
const lookup = { reference: "7K3Q9P", email: "alex@example.com" };
const ok = (order: ManagedOrder) => ({ ok: true, value: order }) as const;

/** Renders the flow and finds `order`. */
async function find(order: ManagedOrder) {
  const user = userEvent.setup();
  const findOrder = vi.fn().mockResolvedValue(ok(order));
  const cancelOrder = vi
    .fn()
    .mockResolvedValue(ok({ ...order, status: "cancelled", canCancel: false }));
  render(
    <ManageOrder
      initialReference="7K3Q9P"
      findOrder={findOrder}
      cancelOrder={cancelOrder}
    />,
  );
  await user.type(screen.getByLabelText("Email"), "alex@example.com");
  await user.click(screen.getByRole("button", { name: "Find order" }));
  const heading = await screen.findByRole("heading", {
    name: "Order PU-7K3Q9P",
  });
  return { user, findOrder, cancelOrder, heading };
}

describe("ManageOrder", () => {
  it("checks the form before asking for anything", async () => {
    const user = userEvent.setup();
    const findOrder = vi.fn();
    render(<ManageOrder findOrder={findOrder} />);

    await user.type(screen.getByLabelText("Order reference"), "HW-7K3Q9P");
    await user.click(screen.getByRole("button", { name: "Find order" }));

    expect(screen.getByText(/e\.g\. PU-7K3Q9P\.$/)).toBeInTheDocument();
    expect(
      screen.getByText("Enter the email you ordered with."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Order reference")).toHaveFocus();
    expect(findOrder).not.toHaveBeenCalled();
  });

  it("says why an order can't be shown, and can be tried again", async () => {
    const user = userEvent.setup();
    const findOrder = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: "order-not-found",
        message: ORDER_NOT_FOUND_MESSAGE,
      })
      .mockRejectedValueOnce(new Error("connection lost"));
    render(<ManageOrder initialReference="7K3Q9P" findOrder={findOrder} />);
    await user.type(screen.getByLabelText("Email"), "alex@example.com");

    await user.click(screen.getByRole("button", { name: "Find order" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      ORDER_NOT_FOUND_MESSAGE,
    );
    await user.click(screen.getByRole("button", { name: "Find order" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        ORDER_REQUEST_FAILED_MESSAGE,
      ),
    );
  });

  it("shows where the order is and what's in it, and focuses its heading", async () => {
    const { findOrder, heading } = await find(placed);

    expect(findOrder).toHaveBeenCalledWith(lookup);
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByText("Placed")).toBeInTheDocument();
    expect(screen.getByText("Hearthwick Old Town")).toBeInTheDocument();
    expect(screen.getByText("Friday 18 December 2026")).toBeInTheDocument();
    expect(screen.getByText("6:15 pm")).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Your dishes" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["2 × Hearth bread", "1 × Burnt honey tart"]);
  });

  it("asks before cancelling, and can be backed out of", async () => {
    const { user, cancelOrder, heading } = await find(placed);

    await user.click(screen.getByRole("button", { name: "Cancel order" }));
    expect(
      screen.getByRole("heading", { name: "Cancel this order?" }),
    ).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Keep order" }));

    expect(cancelOrder).not.toHaveBeenCalled();
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("cancels the order and offers to order again", async () => {
    const { user, cancelOrder } = await find(placed);

    await user.click(screen.getByRole("button", { name: "Cancel order" }));
    await user.click(screen.getByRole("button", { name: "Yes, cancel order" }));

    expect(await screen.findByText(ORDER_CANCELLED_NOTICE)).toBeInTheDocument();
    expect(cancelOrder).toHaveBeenCalledWith(lookup);
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel order" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Order again" })).toHaveAttribute(
      "href",
      "/order",
    );
  });

  it("says why it couldn't be cancelled after all", async () => {
    const { user, cancelOrder } = await find(placed);
    cancelOrder.mockResolvedValue({
      ok: false,
      error: "order-closed",
      message: ORDER_CLOSED_MESSAGES.ready,
    });

    await user.click(screen.getByRole("button", { name: "Cancel order" }));
    await user.click(screen.getByRole("button", { name: "Yes, cancel order" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      ORDER_CLOSED_MESSAGES.ready,
    );
  });

  it.each(["placed", "ready", "collected", "cancelled"] as const)(
    "explains why a %s order can't be cancelled",
    async (status) => {
      await find({ ...placed, status, canCancel: false });

      expect(
        screen.getByText(ORDER_CLOSED_MESSAGES[status]),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Cancel order" }),
      ).not.toBeInTheDocument();
    },
  );
});
