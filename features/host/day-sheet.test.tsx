import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DaySheet as DaySheetData } from "@/lib/host";
import type { DayBooking } from "@/lib/types";

import { DaySheet } from "./day-sheet";

// The arrival buttons import the Server Actions module; its server-only
// imports aren't needed to render them.
vi.mock("./actions", () => ({ markArrivalAction: vi.fn() }));

function booking(overrides: Partial<DayBooking>): DayBooking {
  return {
    id: crypto.randomUUID(),
    reference: "7K3Q9P",
    status: "confirmed",
    time: "19:00",
    endTime: "21:00",
    partySize: 2,
    table: "T1",
    guestName: "Alex Doe",
    guestPhone: "416 555 0199",
    notes: "",
    arrival: null,
    markedBy: null,
    source: "online",
    guestProfileId: null,
    guest: null,
    ...overrides,
  };
}

function sheet(overrides: Partial<DaySheetData> = {}): DaySheetData {
  return {
    locationId: "riverside",
    date: "2026-12-09",
    today: "2026-12-09",
    now: "18:30",
    bookings: [],
    ...overrides,
  };
}

describe("DaySheet", () => {
  it("names the location and day, and marks today", () => {
    render(<DaySheet sheet={sheet()} />);

    expect(
      screen.getByRole("heading", {
        name: "Riverside · Wednesday 9 December 2026",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
  });

  it("doesn't call another day today", () => {
    render(<DaySheet sheet={sheet({ date: "2026-12-10" })} />);

    expect(screen.queryByText("Today")).not.toBeInTheDocument();
  });

  it("says when there are no bookings", () => {
    render(<DaySheet sheet={sheet()} />);

    expect(screen.getByText("0 bookings · 0 guests")).toBeInTheDocument();
    expect(
      screen.getByText("No bookings for this day yet."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("lists each booking with who, when, how many, where and what they asked for", () => {
    render(
      <DaySheet
        sheet={sheet({
          bookings: [
            booking({
              time: "18:00",
              endTime: "20:00",
              partySize: 4,
              table: "T3",
              guestName: "Sam Lee",
              guestPhone: "+1 416 555 0123",
              reference: "ABC234",
              notes: "A high chair",
            }),
          ],
        })}
      />,
    );

    const table = screen.getByRole("table", {
      name: "Bookings at Riverside on Wednesday 9 December 2026",
    });
    const row = within(table).getAllByRole("row")[1];
    expect(within(row).getByRole("rowheader")).toHaveTextContent("Sam Lee");
    expect(row).toHaveTextContent("6:00 pm");
    expect(row).toHaveTextContent("until 8:00 pm");
    expect(row).toHaveTextContent("4 guests");
    expect(row).toHaveTextContent("T3");
    expect(row).toHaveTextContent("A high chair");
    expect(row).toHaveTextContent("HW-ABC234");
    expect(
      within(row).getByRole("link", { name: "+1 416 555 0123" }),
    ).toHaveAttribute("href", "tel:+14165550123");
  });

  it("keeps cancelled bookings listed but leaves them out of the totals", () => {
    render(
      <DaySheet
        sheet={sheet({
          bookings: [
            booking({ guestName: "Kept", partySize: 3 }),
            booking({ guestName: "Kept too", partySize: 1 }),
            booking({ guestName: "Gone", partySize: 6, status: "cancelled" }),
          ],
        })}
      />,
    );

    expect(
      screen.getByText("2 bookings · 4 guests · 1 cancelled"),
    ).toBeInTheDocument();
    const gone = screen.getByRole("row", { name: /Gone/ });
    expect(within(gone).getByText("Cancelled")).toBeInTheDocument();
  });

  it("uses the singular for one booking and one guest", () => {
    render(
      <DaySheet sheet={sheet({ bookings: [booking({ partySize: 1 })] })} />,
    );

    expect(screen.getByText("1 booking · 1 guest")).toBeInTheDocument();
  });
});

describe("DaySheet arrivals", () => {
  const rowOf = (name: string) =>
    screen.getByRole("row", { name: new RegExp(name) });

  it("shows whether each guest has been seated or was a no-show", () => {
    render(
      <DaySheet
        sheet={sheet({
          bookings: [
            booking({ guestName: "Waiting" }),
            booking({ guestName: "Here", arrival: "seated" }),
            booking({ guestName: "Absent", arrival: "no_show" }),
          ],
        })}
      />,
    );

    expect(within(rowOf("Waiting")).getByText("Confirmed")).toBeInTheDocument();
    expect(within(rowOf("Here")).getByText("Seated")).toBeInTheDocument();
    expect(within(rowOf("Absent")).getByText("No-show")).toBeInTheDocument();
  });

  it("says who marked each guest", () => {
    render(
      <DaySheet
        sheet={sheet({
          bookings: [
            booking({
              guestName: "Here",
              arrival: "seated",
              markedBy: "Sam Host",
            }),
            booking({ guestName: "Waiting" }),
            booking({
              guestName: "Orphan",
              arrival: "no_show",
              markedBy: null,
            }),
          ],
        })}
      />,
    );

    expect(within(rowOf("Here")).getByText("by Sam Host")).toBeInTheDocument();
    expect(
      within(rowOf("Waiting")).queryByText(/^by /),
    ).not.toBeInTheDocument();
    expect(within(rowOf("Orphan")).queryByText(/^by /)).not.toBeInTheDocument();
  });

  it("links each guest with a profile to it", () => {
    const profileId = "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60";
    render(
      <DaySheet
        sheet={sheet({
          bookings: [
            booking({ guestName: "Alex Doe", guestProfileId: profileId }),
            booking({ guestName: "Pat", source: "walk_in" }),
          ],
        })}
      />,
    );

    expect(
      within(rowOf("Alex Doe")).getByRole("link", { name: "Alex Doe" }),
    ).toHaveAttribute("href", `/host/guests/${profileId}`);
    expect(
      within(rowOf("Pat")).queryByRole("link", { name: "Pat" }),
    ).not.toBeInTheDocument();
  });

  it("shows what a guest's profile says, as part of the row's name", () => {
    render(
      <DaySheet
        sheet={sheet({
          bookings: [
            booking({
              guestName: "Alex Doe",
              guestProfileId: "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60",
              guest: {
                tags: ["vip", "allergy"],
                visitsBefore: 2,
                noShowsBefore: 1,
              },
            }),
            booking({
              guestName: "New Guest",
              guestProfileId: "1b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60",
              guest: { tags: [], visitsBefore: 0, noShowsBefore: 0 },
            }),
            booking({
              guestName: "Called Off",
              status: "cancelled",
              guestProfileId: "2b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60",
              guest: { tags: ["vip"], visitsBefore: 4, noShowsBefore: 0 },
            }),
          ],
        })}
      />,
    );

    const alex = rowOf("Alex Doe");
    expect(alex).toHaveAccessibleName(
      /Alex Doe.*Allergy.*VIP.*3rd visit.*1 past no-show/,
    );
    expect(
      within(rowOf("New Guest")).getByText("First visit"),
    ).toBeInTheDocument();
    // Cancelled bookings stay plain: the guest isn't coming.
    expect(
      within(rowOf("Called Off")).queryByText("VIP"),
    ).not.toBeInTheDocument();
  });

  it("tags walk-ins", () => {
    render(
      <DaySheet
        sheet={sheet({
          bookings: [
            booking({
              guestName: "Pat",
              source: "walk_in",
              arrival: "seated",
            }),
            booking({ guestName: "Online" }),
          ],
        })}
      />,
    );

    expect(within(rowOf("Pat")).getByText("Walk-in")).toBeInTheDocument();
    expect(
      within(rowOf("Online")).queryByText("Walk-in"),
    ).not.toBeInTheDocument();
  });

  it("offers a no-show only once the booking's time has passed", () => {
    render(
      <DaySheet
        sheet={sheet({
          now: "18:30",
          bookings: [
            booking({ guestName: "Early", time: "18:00" }),
            booking({ guestName: "Later", time: "19:00" }),
          ],
        })}
      />,
    );

    const early = within(rowOf("Early"));
    expect(early.getByRole("button", { name: "Seat Early" })).toBeVisible();
    expect(early.getByRole("button", { name: "No-show Early" })).toBeVisible();
    const later = within(rowOf("Later"));
    expect(later.getByRole("button", { name: "Seat Later" })).toBeVisible();
    expect(
      later.queryByRole("button", { name: /No-show/ }),
    ).not.toBeInTheDocument();
  });

  it("offers to undo a mark, and to remove a walk-in", () => {
    render(
      <DaySheet
        sheet={sheet({
          bookings: [
            booking({ guestName: "Here", arrival: "seated" }),
            booking({
              guestName: "Dropped in",
              arrival: "seated",
              source: "walk_in",
            }),
          ],
        })}
      />,
    );

    expect(
      within(rowOf("Here")).getByRole("button", { name: "Undo Here" }),
    ).toBeVisible();
    expect(
      within(rowOf("Dropped in")).getByRole("button", {
        name: "Remove Dropped in",
      }),
    ).toBeVisible();
  });

  it("only lets hosts mark today's bookings that aren't cancelled", () => {
    const { unmount } = render(
      <DaySheet
        sheet={sheet({
          bookings: [booking({ guestName: "Gone", status: "cancelled" })],
        })}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    unmount();

    render(
      <DaySheet
        sheet={sheet({ date: "2026-12-10", bookings: [booking({})] })}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("counts seated guests and no-shows, leaving no-shows' guests out", () => {
    render(
      <DaySheet
        sheet={sheet({
          bookings: [
            booking({ partySize: 2 }),
            booking({ partySize: 3, arrival: "seated" }),
            booking({ partySize: 4, arrival: "no_show" }),
            booking({ partySize: 5, status: "cancelled" }),
          ],
        })}
      />,
    );

    expect(
      screen.getByText(
        "3 bookings · 5 guests · 1 seated · 1 no-show · 1 cancelled",
      ),
    ).toBeInTheDocument();
  });
});
