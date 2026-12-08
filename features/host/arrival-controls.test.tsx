import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { NOT_DUE_MESSAGE } from "@/lib/host/rules";

import type { ArrivalState } from "./actions";
import { ArrivalControls } from "./arrival-controls";

// The buttons import the Server Actions module; its server-only imports
// aren't needed when the test injects the action.
vi.mock("./actions", () => ({ markArrivalAction: vi.fn() }));

const booking = {
  id: "8d3b5c1e-4b8f-4c39-9c51-2f8f6b0a7e21",
  guestName: "Sam Lee",
  arrival: null,
  source: "online",
} as const;

function submitted() {
  const action = vi.fn<
    (previous: ArrivalState, formData: FormData) => Promise<ArrivalState>
  >(async () => ({ message: null }));
  const sent = () => {
    const formData = action.mock.calls[0][1];
    return {
      bookingId: formData.get("bookingId"),
      arrival: formData.get("arrival"),
    };
  };
  return { action, sent };
}

describe("ArrivalControls", () => {
  it("seats the guest", async () => {
    const { action, sent } = submitted();
    render(<ArrivalControls booking={booking} due={false} action={action} />);

    await userEvent.click(screen.getByRole("button", { name: "Seat Sam Lee" }));

    expect(sent()).toEqual({ bookingId: booking.id, arrival: "seated" });
  });

  it("marks a no-show once the booking is due", async () => {
    const { action, sent } = submitted();
    render(<ArrivalControls booking={booking} due action={action} />);

    await userEvent.click(
      screen.getByRole("button", { name: "No-show Sam Lee" }),
    );

    expect(sent()).toEqual({ bookingId: booking.id, arrival: "no_show" });
  });

  it("undoes a mark", async () => {
    const { action, sent } = submitted();
    render(
      <ArrivalControls
        booking={{ ...booking, arrival: "no_show" }}
        due
        action={action}
      />,
    );

    expect(
      screen.queryByRole("button", { name: /Seat|No-show/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo Sam Lee" }));

    expect(sent()).toEqual({ bookingId: booking.id, arrival: "undo" });
  });

  it("says why a mark failed", async () => {
    const action = vi.fn(async () => ({ message: NOT_DUE_MESSAGE }));
    render(<ArrivalControls booking={booking} due action={action} />);

    await userEvent.click(
      screen.getByRole("button", { name: "No-show Sam Lee" }),
    );

    expect(await screen.findByText(NOT_DUE_MESSAGE)).toBeInTheDocument();
  });
});
