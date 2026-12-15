import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ORDER_CHANGED_MESSAGE } from "@/lib/orders";

import type { OrderMoveState } from "./order-actions";
import { OrderControls } from "./order-controls";

// The buttons import the Server Actions module; its server-only imports
// aren't needed when the test injects the action.
vi.mock("./order-actions", () => ({ moveOrderAction: vi.fn() }));

const order = {
  id: "8d3b5c1e-4b8f-4c39-9c51-2f8f6b0a7e21",
  reference: "7K3Q9P",
  status: "placed",
} as const;

function submitted(message: string | null = null) {
  const action = vi.fn<
    (previous: OrderMoveState, formData: FormData) => Promise<OrderMoveState>
  >(async () => ({ message }));
  const sent = () => Object.fromEntries(action.mock.calls[0][1]);
  return { action, sent };
}

describe("OrderControls", () => {
  it.each([
    ["placed", "Mark ready PU-7K3Q9P", "ready"],
    ["ready", "Mark collected PU-7K3Q9P", "collected"],
  ] as const)("moves a %s order on", async (status, name, to) => {
    const { action, sent } = submitted();
    render(<OrderControls order={{ ...order, status }} due action={action} />);

    await userEvent.click(screen.getByRole("button", { name }));

    expect(sent()).toEqual({ orderId: order.id, from: status, to });
  });

  it("asks before cancelling, and says the guest is told", async () => {
    const { action, sent } = submitted();
    render(<OrderControls order={order} due action={action} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Cancel PU-7K3Q9P" }),
    );
    expect(action).not.toHaveBeenCalled();
    expect(
      screen.getByRole("group", { name: "Cancel PU-7K3Q9P?" }),
    ).toHaveTextContent("The guest is told by email");

    await userEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    expect(sent()).toEqual({
      orderId: order.id,
      from: "placed",
      to: "cancelled",
    });
  });

  it("keeps an order, going back to the button that asked", async () => {
    const { action } = submitted();
    render(<OrderControls order={order} due action={action} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Cancel PU-7K3Q9P" }),
    );

    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Cancel PU-7K3Q9P" }),
      ).toHaveFocus(),
    );
    expect(action).not.toHaveBeenCalled();
  });

  it("can only cancel an order for a later day", () => {
    render(<OrderControls order={order} due={false} />);

    expect(
      screen.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Cancel"]);
  });

  it.each(["collected", "cancelled"] as const)(
    "offers nothing for a %s order",
    (status) => {
      render(<OrderControls order={{ ...order, status }} due />);

      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    },
  );

  it("says why a move failed, even once the order shows its new status", async () => {
    const { action } = submitted(ORDER_CHANGED_MESSAGE);
    const { rerender } = render(
      <OrderControls order={order} due action={action} />,
    );
    await userEvent.click(screen.getByRole("button", { name: /^Mark ready/ }));

    expect(await screen.findByText(ORDER_CHANGED_MESSAGE)).toBeInTheDocument();
    rerender(
      <OrderControls
        order={{ ...order, status: "cancelled" }}
        due
        action={action}
      />,
    );
    expect(screen.getByText(ORDER_CHANGED_MESSAGE)).toBeInTheDocument();
  });
});
