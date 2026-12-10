import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { format } from "date-fns";
import { describe, expect, it, vi } from "vitest";

import { BOOKING_NOT_FOUND_MESSAGE, BookingNotFoundError } from "@/lib/booking";
import type { BookingTimelineEvent } from "@/lib/types";

import { BookingHistory, describeBookingEvent } from "./booking-history";

const at = "2026-12-04T17:02:00.000Z";
const slot = { date: "2026-12-04", time: "19:00", partySize: 2 };

describe("describeBookingEvent", () => {
  it.each<[string, BookingTimelineEvent, string]>([
    ["a booking", { kind: "confirmed", by: "guest", at }, "Booked"],
    [
      "a move",
      {
        kind: "changed",
        by: "guest",
        at,
        from: slot,
        to: { ...slot, date: "2026-12-05", time: "20:00" },
      },
      "Moved from Fri 4 Dec, 7:00 pm to Sat 5 Dec, 8:00 pm",
    ],
    [
      "a move with a new party size",
      {
        kind: "changed",
        by: "guest",
        at,
        from: slot,
        to: { date: "2026-12-05", time: "20:00", partySize: 4 },
      },
      "Moved from Fri 4 Dec, 7:00 pm to Sat 5 Dec, 8:00 pm (party of 4)",
    ],
    [
      "only a new party size",
      {
        kind: "changed",
        by: "guest",
        at,
        from: slot,
        to: { ...slot, partySize: 1 },
      },
      "Changed from 2 guests to 1 guest",
    ],
    ["a cancellation", { kind: "cancelled", by: "guest", at }, "Cancelled"],
    [
      "a seat",
      { kind: "seated", by: "restaurant", at },
      "Seated by the restaurant",
    ],
    [
      "a no-show",
      { kind: "no_show", by: "restaurant", at },
      "Marked as a no-show by the restaurant",
    ],
    [
      "an undone no-show",
      { kind: "arrival_undone", by: "restaurant", at, undid: "no_show" },
      "The restaurant undid the no-show mark",
    ],
    [
      "a walk-in",
      { kind: "walk_in", by: "restaurant", at },
      "Seated as a walk-in by the restaurant",
    ],
  ])("describes %s", (_, event, words) => {
    expect(describeBookingEvent(event)).toBe(words);
  });
});

describe("BookingHistory", () => {
  const history: BookingTimelineEvent[] = [
    { kind: "confirmed", by: "guest", at },
    { kind: "seated", by: "restaurant", at: "2026-12-04T19:05:00.000Z" },
  ];

  function renderHistory(
    getBookingTimeline: () => Promise<BookingTimelineEvent[]>,
  ) {
    const service = { getBookingTimeline: vi.fn(getBookingTimeline) };
    render(
      <BookingHistory
        reference="7K3Q9P"
        email="alex@example.com"
        service={service}
        dark
      />,
    );
    return service;
  }

  it("loads only once opened, then lists the events oldest first", async () => {
    const user = userEvent.setup();
    const service = renderHistory(async () => history);
    expect(service.getBookingTimeline).not.toHaveBeenCalled();

    await user.click(screen.getByText("History"));

    const items = within(await screen.findByRole("list")).getAllByRole(
      "listitem",
    );
    expect(items.map((item) => item.textContent)).toEqual([
      `Booked·${format(new Date(at), "d MMM, h:mm aaa")}`,
      `Seated by the restaurant·${format(new Date(history[1].at), "d MMM, h:mm aaa")}`,
    ]);
    expect(within(items[0]).getByText(/Dec/)).toHaveAttribute("datetime", at);
    expect(service.getBookingTimeline).toHaveBeenCalledWith({
      reference: "7K3Q9P",
      email: "alex@example.com",
    });

    // Closing and opening again keeps what was loaded.
    await user.click(screen.getByText("History"));
    await user.click(screen.getByText("History"));
    expect(service.getBookingTimeline).toHaveBeenCalledTimes(1);
  });

  // Browsers open a <summary> with Enter or Space, which jsdom doesn't
  // do: e2e/account.spec.ts opens it with the keyboard.
  it("can be reached with the keyboard", async () => {
    const user = userEvent.setup();
    renderHistory(async () => history);

    await user.tab();

    expect(screen.getByText("History")).toHaveFocus();
  });

  it("says it's loading", async () => {
    const user = userEvent.setup();
    renderHistory(() => new Promise(() => {}));

    await user.click(screen.getByText("History"));

    expect(screen.getByText("Loading history…")).toBeInTheDocument();
  });

  it("says why it failed, and tries again on request", async () => {
    const user = userEvent.setup();
    let calls = 0;
    renderHistory(async () => {
      calls += 1;
      if (calls === 1) {
        throw new BookingNotFoundError(BOOKING_NOT_FOUND_MESSAGE);
      }
      return history;
    });

    await user.click(screen.getByText("History"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      BOOKING_NOT_FOUND_MESSAGE,
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("list")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("hides unexpected errors behind a general message", async () => {
    const user = userEvent.setup();
    renderHistory(async () => {
      throw new Error("connection refused");
    });

    await user.click(screen.getByText("History"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Something went wrong. Please try again.",
    );
  });
});
