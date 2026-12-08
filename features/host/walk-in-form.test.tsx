import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { noTableMessage } from "@/lib/host/rules";

import type { WalkInState } from "./actions";
import { WalkInForm } from "./walk-in-form";

// The form imports the Server Actions module; its server-only imports
// aren't needed when the test injects the action.
vi.mock("./actions", () => ({ addWalkInAction: vi.fn() }));

type Action = (
  previous: WalkInState,
  formData: FormData,
) => Promise<WalkInState>;

describe("WalkInForm", () => {
  it("seats a party of two by default, with no name needed", async () => {
    const action = vi.fn<Action>(async () => ({
      message: null,
      seated: "Seated at T3 until 9:00 pm.",
      partySize: "",
      guestName: "",
    }));
    render(<WalkInForm locationId="riverside" action={action} />);

    expect(screen.getByLabelText("Party size")).toHaveValue(2);
    await userEvent.click(screen.getByRole("button", { name: "Seat walk-in" }));

    const formData = action.mock.calls[0][1];
    expect(Object.fromEntries(formData)).toEqual({
      location: "riverside",
      partySize: "2",
      guestName: "",
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Seated at T3 until 9:00 pm.",
    );
  });

  it("sends the party size and name as typed", async () => {
    const action = vi.fn<Action>(async () => ({
      message: null,
      seated: "Seated at T5 until 9:30 pm.",
      partySize: "",
      guestName: "",
    }));
    render(<WalkInForm locationId="downtown" action={action} />);

    const size = screen.getByLabelText("Party size");
    await userEvent.clear(size);
    await userEvent.type(size, "5");
    await userEvent.type(screen.getByLabelText(/Name/), "Jo");
    await userEvent.click(screen.getByRole("button", { name: "Seat walk-in" }));

    const formData = action.mock.calls[0][1];
    expect(formData.get("partySize")).toBe("5");
    expect(formData.get("guestName")).toBe("Jo");
  });

  it("says why it failed and keeps what was typed", async () => {
    const action = vi.fn<Action>(async () => ({
      message: noTableMessage(6),
      seated: null,
      partySize: "6",
      guestName: "Jo",
    }));
    render(<WalkInForm locationId="riverside" action={action} />);

    await userEvent.click(screen.getByRole("button", { name: "Seat walk-in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No table for 6 is free right now.",
    );
    expect(screen.getByLabelText("Party size")).toHaveValue(6);
    expect(screen.getByLabelText(/Name/)).toHaveValue("Jo");
    expect(screen.getByLabelText("Party size")).toHaveAccessibleDescription(
      "No table for 6 is free right now.",
    );
  });
});
