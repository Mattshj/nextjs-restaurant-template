import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DayOrders } from "@/lib/host";
import type { DayOrder } from "@/lib/types";

import { OrderList } from "./order-list";

// The buttons import the Server Actions module; its server-only imports
// aren't needed to render them.
vi.mock("./order-actions", () => ({ moveOrderAction: vi.fn() }));

function order(overrides: Partial<DayOrder> = {}): DayOrder {
  return {
    id: crypto.randomUUID(),
    reference: "7K3Q9P",
    status: "placed",
    time: "18:00",
    guestName: "Alex Doe",
    guestPhone: "416 555 0199",
    notes: "",
    items: [
      { id: "half-chicken", name: "Half chicken", quantity: 2 },
      { id: "honey-tart", name: "Burnt honey tart", quantity: 1 },
    ],
    movedBy: null,
    cancelledByGuest: false,
    ...overrides,
  };
}

function day(overrides: Partial<DayOrders> = {}): DayOrders {
  return {
    locationId: "riverside",
    date: "2026-12-16",
    today: "2026-12-16",
    orders: [],
    ...overrides,
  };
}

describe("OrderList", () => {
  it("names the location and day, and says when there are no orders", () => {
    render(<OrderList day={day()} />);

    expect(
      screen.getByRole("heading", {
        name: "Riverside · Wednesday 16 December 2026",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(screen.getByText("0 orders · 0 dishes")).toBeInTheDocument();
    expect(
      screen.getByText("No pickup orders for this day yet."),
    ).toBeInTheDocument();
  });

  it("groups orders by pickup time", () => {
    render(
      <OrderList
        day={day({
          orders: [
            order({ reference: "AAAAA2", time: "18:00" }),
            order({ reference: "AAAAA3", time: "18:00" }),
            order({ reference: "AAAAA4", time: "18:15" }),
          ],
        })}
      />,
    );

    const six = screen.getByRole("region", { name: "6:00 pm" });
    expect(within(six).getAllByRole("article")).toHaveLength(2);
    const quarterPast = screen.getByRole("region", { name: "6:15 pm" });
    expect(within(quarterPast).getAllByRole("article")).toHaveLength(1);
  });

  it("shows who it's for, every dish and what they asked for", () => {
    render(<OrderList day={day({ orders: [order({ notes: "No nuts" })] })} />);

    const card = screen.getByRole("article", { name: "Order PU-7K3Q9P" });
    expect(
      within(card).getByRole("heading", { name: "Alex Doe" }),
    ).toBeInTheDocument();
    expect(
      within(card).getByRole("link", { name: "416 555 0199" }),
    ).toHaveAttribute("href", "tel:4165550199");
    expect(
      within(card)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["2 × Half chicken", "1 × Burnt honey tart"]);
    expect(card).toHaveTextContent("Special requests: No nuts");
  });

  it("says who made the last move", () => {
    render(
      <OrderList
        day={day({ orders: [order({ status: "ready", movedBy: "Sam Host" })] })}
      />,
    );

    expect(screen.getByText("Ready by Sam Host")).toBeInTheDocument();
  });

  it("says when the guest cancelled it themselves", () => {
    render(
      <OrderList
        day={day({
          orders: [order({ status: "cancelled", cancelledByGuest: true })],
        })}
      />,
    );

    expect(screen.getByText("Cancelled by the guest")).toBeInTheDocument();
  });

  it("counts cancelled orders apart, without their dishes", () => {
    render(
      <OrderList
        day={day({
          orders: [
            order({ status: "ready" }),
            order({ status: "collected" }),
            order({ status: "cancelled" }),
          ],
        })}
      />,
    );

    expect(
      screen.getByText(
        "2 orders · 6 dishes · 1 ready · 1 collected · 1 cancelled",
      ),
    ).toBeInTheDocument();
  });

  it("doesn't offer to finish orders for a later day", () => {
    render(<OrderList day={day({ date: "2026-12-17", orders: [order()] })} />);

    expect(screen.queryByText("Today")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Mark ready/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Cancel PU-7K3Q9P" }),
    ).toBeInTheDocument();
  });
});
