import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { DaySheet as DaySheetData } from "@/lib/host";
import type { DayBooking } from "@/lib/types";

import { DaySheet } from "./day-sheet";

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
    ...overrides,
  };
}

function sheet(overrides: Partial<DaySheetData> = {}): DaySheetData {
  return {
    locationId: "riverside",
    date: "2026-12-09",
    today: "2026-12-09",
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
