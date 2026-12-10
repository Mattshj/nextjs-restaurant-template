import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type {
  GuestProfile as GuestProfileData,
  GuestProfileBooking,
  StaffTimelineEvent,
} from "@/lib/types";

import { describeStaffEvent, GuestProfile } from "./guest-profile";

// The notes and tags forms import the Server Actions module; its
// server-only imports aren't needed to render them.
vi.mock("./actions", () => ({
  addNoteAction: vi.fn(),
  deleteNoteAction: vi.fn(),
  setTagAction: vi.fn(),
}));

function booking(
  overrides: Partial<GuestProfileBooking> = {},
): GuestProfileBooking {
  return {
    id: crypto.randomUUID(),
    reference: "7K3Q9P",
    locationId: "riverside",
    timeZone: "America/Toronto",
    date: "2026-12-04",
    time: "19:00",
    partySize: 2,
    status: "confirmed",
    arrival: null,
    guestName: "Alex Doe",
    notes: "",
    timeline: [],
    ...overrides,
  };
}

function profile(overrides: Partial<GuestProfileData> = {}): GuestProfileData {
  return {
    id: "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60",
    email: "alex@example.com",
    name: "Alex Doe",
    phone: "416 555 0199",
    hasAccount: false,
    since: "2025-03-01T12:00:00.000Z",
    tags: [],
    notes: [],
    stats: {
      bookings: 1,
      upcoming: 1,
      visits: 4,
      noShows: 1,
      cancellations: 2,
      averagePartySize: 3.5,
      favouriteLocation: "riverside",
      firstVisit: "2025-03-07",
      lastVisit: "2026-11-20",
    },
    bookings: [booking()],
    ...overrides,
  };
}

const stat = (term: string) =>
  screen.getByText(term, { selector: "dt" }).nextElementSibling;

describe("GuestProfile", () => {
  it("shows who the guest is and how to reach them", () => {
    render(<GuestProfile profile={profile({ hasAccount: true })} />);

    expect(
      screen.getByRole("heading", { level: 2, name: "Alex Doe" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Has an account")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "alex@example.com" }),
    ).toHaveAttribute("href", "mailto:alex@example.com");
    expect(screen.getByRole("link", { name: "416 555 0199" })).toHaveAttribute(
      "href",
      "tel:4165550199",
    );
    expect(stat("Guest since")).toHaveTextContent("March 2025");
  });

  it("names a guest by email when no booking gave a name, and says when there's no phone", () => {
    render(<GuestProfile profile={profile({ name: "", phone: "" })} />);

    expect(
      screen.getByRole("heading", { level: 2, name: "alex@example.com" }),
    ).toBeInTheDocument();
    expect(stat("Phone")).toHaveTextContent("None given");
    expect(screen.queryByText("Has an account")).not.toBeInTheDocument();
  });

  it("gives the numbers at a glance", () => {
    render(<GuestProfile profile={profile()} />);

    expect(stat("Visits")).toHaveTextContent("4");
    expect(stat("No-shows")).toHaveTextContent("1");
    expect(stat("Cancellations")).toHaveTextContent("2");
    expect(stat("Upcoming")).toHaveTextContent("1");
    expect(stat("Usual party")).toHaveTextContent("3.5");
    expect(stat("Favourite location")).toHaveTextContent("Riverside");
    expect(stat("First visit")).toHaveTextContent("Fri 7 Mar 2025");
    expect(stat("Last visit")).toHaveTextContent("Fri 20 Nov 2026");
  });

  it("says 'None yet' for a guest who hasn't visited", () => {
    render(
      <GuestProfile
        profile={profile({
          stats: {
            bookings: 1,
            upcoming: 0,
            visits: 0,
            noShows: 0,
            cancellations: 1,
            averagePartySize: null,
            favouriteLocation: null,
            firstVisit: null,
            lastVisit: null,
          },
        })}
      />,
    );

    for (const term of [
      "Usual party",
      "Favourite location",
      "First visit",
      "Last visit",
    ]) {
      expect(stat(term)).toHaveTextContent("None yet");
    }
  });

  it("lists each booking with its status, and a name it was booked under", () => {
    render(
      <GuestProfile
        profile={profile({
          stats: { ...profile().stats, bookings: 3 },
          bookings: [
            booking({ arrival: "seated", notes: "Window seat" }),
            booking({
              status: "cancelled",
              guestName: "A. Doe",
              reference: "AAAAAA",
            }),
            booking({ arrival: "no_show", reference: "BBBBBB" }),
          ],
        })}
      />,
    );

    const [seated, cancelled, noShow] = screen.getAllByRole("article");
    expect(within(seated).getByText("Seated")).toBeInTheDocument();
    expect(within(seated).getByText("Window seat")).toBeInTheDocument();
    expect(
      within(seated).getByRole("heading", {
        name: "Fri 4 Dec 2026, 7:00 pm · Riverside",
      }),
    ).toBeInTheDocument();
    expect(within(cancelled).getByText("Cancelled")).toBeInTheDocument();
    expect(
      within(cancelled).getByText(/booked as A\. Doe/),
    ).toBeInTheDocument();
    expect(within(seated).queryByText(/booked as/)).not.toBeInTheDocument();
    expect(within(noShow).getByText("No-show")).toBeInTheDocument();
    expect(screen.getByText("3 bookings, newest first.")).toBeInTheDocument();
  });

  it("says when only the latest bookings are listed", () => {
    render(
      <GuestProfile
        profile={profile({ stats: { ...profile().stats, bookings: 60 } })}
      />,
    );

    expect(
      screen.getByText("The latest 1 of 60 bookings, newest first."),
    ).toBeInTheDocument();
  });

  it("shows a booking's history at its location's time, naming who acted", async () => {
    const user = userEvent.setup();
    render(
      <GuestProfile
        profile={profile({
          bookings: [
            booking({
              timeline: [
                {
                  at: "2026-12-01T17:00:00.000Z",
                  by: "guest",
                  kind: "confirmed",
                  staffName: null,
                },
                {
                  at: "2026-12-05T00:05:00.000Z",
                  by: "restaurant",
                  kind: "seated",
                  staffName: "Sam Host",
                },
              ],
            }),
          ],
        })}
      />,
    );

    await user.click(screen.getByText("History of HW-7K3Q9P"));

    const lines = screen.getAllByRole("listitem").slice(-2);
    expect(lines[0]).toHaveTextContent("Booked by the guest·1 Dec, 12:00 pm");
    // 00:05 UTC on the 5th is 7:05 pm on the 4th in Toronto.
    expect(lines[1]).toHaveTextContent("Seated by Sam Host·4 Dec, 7:05 pm");
  });
});

describe("describeStaffEvent", () => {
  const at = "2026-12-01T17:00:00.000Z";
  const staff = { at, by: "restaurant", staffName: "Sam Host" } as const;
  const slot = { date: "2026-12-04", time: "19:00", partySize: 2 };

  it.each<[StaffTimelineEvent, string]>([
    [
      { at, by: "guest", staffName: null, kind: "cancelled" },
      "Cancelled by the guest",
    ],
    [{ ...staff, kind: "confirmed" }, "Booked by Sam Host"],
    [{ ...staff, kind: "walk_in" }, "Seated as a walk-in by Sam Host"],
    [{ ...staff, kind: "no_show" }, "Marked as a no-show by Sam Host"],
    [
      { ...staff, kind: "arrival_undone", undid: "seated" },
      "Seated mark undone by Sam Host",
    ],
    [
      { ...staff, staffName: null, kind: "arrival_undone", undid: "no_show" },
      "No-show mark undone by staff",
    ],
    [
      {
        at,
        by: "guest",
        staffName: null,
        kind: "changed",
        from: slot,
        to: { ...slot, partySize: 4 },
      },
      "Changed from 2 guests to 4 guests by the guest",
    ],
    [
      {
        at,
        by: "guest",
        staffName: null,
        kind: "changed",
        from: slot,
        to: { date: "2026-12-05", time: "20:00", partySize: 4 },
      },
      "Moved from Fri 4 Dec, 7:00 pm to Sat 5 Dec, 8:00 pm (party of 4) by the guest",
    ],
  ])("describes %j", (event, text) => {
    expect(describeStaffEvent(event)).toBe(text);
  });
});
