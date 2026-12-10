import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { use } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { formatReference, formatTime } from "@/lib/booking";
import { createMockBookingService } from "@/lib/mock/bookings";
import type { GuestStats, HoldRequest } from "@/lib/types";

import { AccountDashboard, parseAccountTab } from "./account-dashboard";

// The default service calls the account Server Actions; every test here
// injects the in-memory mock instead.
vi.mock("./actions", () => ({
  cancelAccountBookingAction: vi.fn(),
  changeAccountBookingAction: vi.fn(),
  findTimesForAccountChangeAction: vi.fn(),
  getAccountBookingHistoryAction: vi.fn(),
}));

let search = "";
/** While set, reading the URL suspends, as it does until the page hydrates. */
let urlPending: Promise<void> | null = null;
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    if (urlPending) use(urlPending);
    return new URLSearchParams(search);
  },
}));

beforeEach(() => {
  search = "";
  urlPending = null;
  window.history.replaceState(null, "", "/account");
});

const email = "alex@example.com";
const stats: GuestStats = {
  upcoming: 2,
  visits: 1,
  favouriteLocation: "riverside",
};
const memberSince = new Date(2026, 9, 3);

// Wednesday 25 November 2026, noon: when the bookings are made.
const BOOKED_AT = new Date(2026, 10, 25, 12, 0);
// Friday 27 November, noon: when the account is shown.
const SHOWN_AT = new Date(2026, 10, 27, 12, 0);

/**
 * A mock service with four bookings for Alex, seen on Friday 27 November:
 * one past (Thursday), the next (Saturday), a later one (Wednesday 2
 * December) and one cancelled.
 */
async function serviceWithBookings() {
  let clock = BOOKED_AT;
  const service = createMockBookingService({ now: () => clock, delayMs: 0 });
  const book = async (
    request: Omit<HoldRequest, "time" | "partySize">,
    slot = 0,
  ) => {
    const withParty = { ...request, partySize: 2 };
    const times = await service.getAvailability(withParty);
    const hold = await service.holdTable({
      ...withParty,
      time: times[slot].time,
    });
    return service.confirmBooking(hold.id, {
      name: "Alex Doe",
      email,
      phone: "416 555 0199",
      notes: "",
    });
  };
  const past = await book({ locationId: "riverside", date: "2026-11-26" });
  const next = await book({ locationId: "riverside", date: "2026-11-28" });
  const later = await book({ locationId: "downtown", date: "2026-12-02" });
  const cancelled = await book(
    { locationId: "old-town", date: "2026-12-01" },
    1,
  );
  await service.cancelBooking({ reference: cancelled.reference, email });
  clock = SHOWN_AT;
  return {
    service,
    bookings: await service.listBookingsForEmail(email),
    past,
    next,
    later,
    cancelled,
  };
}

async function renderDashboard(
  overrides: Partial<Parameters<typeof AccountDashboard>[0]> = {},
) {
  const fixture = await serviceWithBookings();
  const user = userEvent.setup();
  render(
    <AccountDashboard
      bookings={fixture.bookings}
      email={email}
      stats={stats}
      memberSince={memberSince}
      service={fixture.service}
      now={() => SHOWN_AT}
      {...overrides}
    />,
  );
  return { ...fixture, user };
}

/** The next booking's card heading, in the Upcoming tab. */
const NEXT_HEADING = "Riverside · Saturday 28 November 2026";

const nextBooking = () => screen.getByRole("region", { name: "Next booking" });
const tab = (name: RegExp) => screen.getByRole("tab", { name });
const panel = () => screen.getByRole("tabpanel");
const cardOf = (reference: string) =>
  within(panel())
    .getByText(formatReference(reference))
    .closest("article") as HTMLElement;

describe("parseAccountTab", () => {
  it("accepts the three tabs, and nothing else", () => {
    expect(parseAccountTab("upcoming")).toBe("upcoming");
    expect(parseAccountTab("past")).toBe("past");
    expect(parseAccountTab("cancelled")).toBe("cancelled");
    expect(parseAccountTab("Past")).toBeNull();
    expect(parseAccountTab("")).toBeNull();
    expect(parseAccountTab(null)).toBeNull();
  });
});

describe("AccountDashboard overview", () => {
  it("shows the next booking, how soon it is, and the guest's numbers", async () => {
    const { next } = await renderDashboard();
    const time = formatTime(next.request.time);
    const reference = formatReference(next.reference);

    const card = nextBooking();
    expect(within(card).getByText(`Tomorrow at ${time}`)).toBeInTheDocument();
    expect(
      within(card).getByText(`Riverside · Saturday 28 November 2026, ${time}`),
    ).toBeInTheDocument();
    expect(
      within(card).getByText(`2 guests · ${reference}`),
    ).toBeInTheDocument();
    for (const name of [
      `Change next booking ${reference}`,
      `Cancel next booking ${reference}`,
      `Add next booking ${reference} to your calendar`,
    ]) {
      expect(within(card).getByRole("button", { name })).toBeInTheDocument();
    }

    const glance = screen.getByRole("region", { name: "At a glance" });
    const terms = within(glance).getAllByRole("term");
    const values = within(glance).getAllByRole("definition");
    expect(terms.map((term) => term.textContent)).toEqual([
      "Upcoming",
      "Visits",
      "Favourite",
      "Member since",
    ]);
    expect(values.map((value) => value.textContent)).toEqual([
      "2",
      "1",
      "Riverside",
      "October 2026",
    ]);
  });

  it("says how many days off a later booking is", async () => {
    await renderDashboard({ now: () => new Date(2026, 10, 25, 9, 0) });

    expect(within(nextBooking()).getByText("In 3 days")).toBeInTheDocument();
  });

  it("names no favourite until there is one", async () => {
    await renderDashboard({ stats: { ...stats, favouriteLocation: null } });

    const glance = screen.getByRole("region", { name: "At a glance" });
    expect(within(glance).queryByText("Favourite")).not.toBeInTheDocument();
    expect(within(glance).getAllByRole("term")).toHaveLength(3);
  });

  it("leads to booking when there are no bookings at all", () => {
    render(
      <AccountDashboard
        bookings={[]}
        email={email}
        stats={{ upcoming: 0, visits: 0, favouriteLocation: null }}
        memberSince={memberSince}
      />,
    );

    expect(
      within(nextBooking()).getByText(/No bookings made with/),
    ).toHaveTextContent(`No bookings made with ${email} yet.`);
    expect(
      within(nextBooking()).getByRole("link", { name: "Book a table" }),
    ).toHaveAttribute("href", "/#book");
    expect(tab(/^Upcoming/)).toHaveAccessibleName("Upcoming 0");
    expect(within(panel()).getByText("Nothing coming up.")).toBeVisible();
  });

  it("leads to booking once nothing is coming up", async () => {
    const { service } = await serviceWithBookings();
    const bookings = (await service.listBookingsForEmail(email)).filter(
      (booking) => !booking.canChange,
    );
    render(
      <AccountDashboard
        bookings={bookings}
        email={email}
        stats={{ ...stats, upcoming: 0 }}
        memberSince={memberSince}
        service={service}
        now={() => SHOWN_AT}
      />,
    );

    expect(
      within(nextBooking()).getByText("Nothing booked for now."),
    ).toBeInTheDocument();
    expect(
      within(nextBooking()).getByRole("link", { name: "Book a table" }),
    ).toBeInTheDocument();
  });
});

describe("AccountDashboard tabs", () => {
  it("counts each tab's bookings, and opens on Upcoming", async () => {
    const { next, later } = await renderDashboard();

    expect(screen.getAllByRole("tab").map((item) => item.textContent)).toEqual([
      "Upcoming 2",
      "Past 1",
      "Cancelled 1",
    ]);
    expect(tab(/^Upcoming/)).toHaveAttribute("aria-selected", "true");
    expect(
      within(panel())
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual([
      "Riverside · Saturday 28 November 2026",
      "Downtown · Wednesday 2 December 2026",
    ]);
    expect(
      within(cardOf(next.reference)).getByRole("button", {
        name: `Change booking ${formatReference(next.reference)}`,
      }),
    ).toBeInTheDocument();
    expect(
      within(cardOf(later.reference)).getByText("Confirmed"),
    ).toBeVisible();
  });

  it("moves between tabs with the keyboard, keeping the tab in the URL", async () => {
    const { past, cancelled, user } = await renderDashboard();

    await user.tab();
    // The first focusable thing is the next booking's Change button; go
    // straight to the selected tab instead.
    tab(/^Upcoming/).focus();
    await user.keyboard("{ArrowRight}");

    expect(tab(/^Past/)).toHaveFocus();
    expect(tab(/^Past/)).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("?tab=past");
    const pastCard = cardOf(past.reference);
    expect(within(pastCard).getByText("Past")).toBeInTheDocument();
    expect(
      within(pastCard).getByRole("link", { name: "Book again at Riverside" }),
    ).toHaveAttribute("href", "/?location=riverside&party=2#book");
    expect(within(pastCard).queryByRole("button")).not.toBeInTheDocument();

    await user.keyboard("{End}");
    expect(tab(/^Cancelled/)).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("?tab=cancelled");
    expect(
      within(cardOf(cancelled.reference)).getByText("Cancelled", {
        selector: "[data-slot=badge]",
      }),
    ).toBeInTheDocument();

    // Tab leaves the tab list for the panel's first control.
    await user.tab();
    expect(panel()).toContainElement(document.activeElement as HTMLElement);

    // The default tab leaves the URL clean.
    tab(/^Cancelled/).focus();
    await user.keyboard("{Home}");
    expect(tab(/^Upcoming/)).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("");
  });

  it("opens on the tab in the URL, or Upcoming for anything else", async () => {
    search = "tab=cancelled";
    const { unmount } = render(
      <AccountDashboard
        bookings={[]}
        email={email}
        stats={stats}
        memberSince={memberSince}
      />,
    );
    expect(tab(/^Cancelled/)).toHaveAttribute("aria-selected", "true");
    expect(within(panel()).getByText("No cancelled bookings.")).toBeVisible();
    unmount();

    search = "tab=everything";
    render(
      <AccountDashboard
        bookings={[]}
        email={email}
        stats={stats}
        memberSince={memberSince}
      />,
    );
    expect(tab(/^Upcoming/)).toHaveAttribute("aria-selected", "true");
  });

  it("shows each tab's own empty state", async () => {
    const { user } = await renderDashboard({ bookings: [] });

    expect(within(panel()).getByText("Nothing coming up.")).toBeVisible();
    await user.click(tab(/^Past/));
    expect(within(panel()).getByText("No past bookings yet.")).toBeVisible();
    await user.click(tab(/^Cancelled/));
    expect(within(panel()).getByText("No cancelled bookings.")).toBeVisible();
  });

  it("keeps what the guest has open when the URL is read", async () => {
    let urlReady = () => {};
    urlPending = new Promise<void>((resolve) => {
      urlReady = resolve;
    });
    const { next, user } = await renderDashboard();
    await user.click(within(cardOf(next.reference)).getByText("History"));
    expect(
      await within(cardOf(next.reference)).findByRole("list"),
    ).toBeInTheDocument();

    urlPending = null;
    urlReady();
    await screen.findByRole("tab", { name: /^Upcoming/ });

    // The same card, history still open: nothing was remounted.
    expect(within(cardOf(next.reference)).getByRole("list")).toBeVisible();
  });
});

describe("AccountDashboard changes", () => {
  it("cancels after asking, then follows the booking to the Cancelled tab", async () => {
    const { service, next, later, user } = await renderDashboard();
    const cancel = vi.spyOn(service, "cancelBooking");
    const reference = formatReference(next.reference);

    await user.click(
      within(cardOf(next.reference)).getByRole("button", {
        name: `Cancel booking ${reference}`,
      }),
    );
    await user.click(
      screen.getByRole("button", { name: "Yes, cancel booking" }),
    );

    expect(cancel).toHaveBeenCalledWith({ reference: next.reference, email });
    expect(
      await screen.findByRole("tab", { name: "Cancelled 2" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(window.location.search).toBe("?tab=cancelled");
    const card = cardOf(next.reference);
    expect(within(card).getByRole("status")).toHaveTextContent(
      "Your booking has been cancelled and the table released.",
    );
    expect(within(card).getByRole("heading", { level: 3 })).toHaveFocus();
    // The next booking is now the later one.
    expect(
      within(nextBooking()).getByText(formatReference(later.reference), {
        exact: false,
      }),
    ).toBeInTheDocument();
    expect(tab(/^Upcoming/)).toHaveAccessibleName("Upcoming 1");

    // Picking a tab doesn't hand focus back to the card.
    await user.click(tab(/^Upcoming/));
    await user.click(tab(/^Cancelled/));
    expect(tab(/^Cancelled/)).toHaveFocus();
  });

  it("keeps a booking when the guest changes their mind", async () => {
    const { service, next, user } = await renderDashboard();
    const cancel = vi.spyOn(service, "cancelBooking");

    await user.click(
      screen.getByRole("button", {
        name: `Cancel booking ${formatReference(next.reference)}`,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Keep booking" }));

    expect(cancel).not.toHaveBeenCalled();
    expect(within(cardOf(next.reference)).getByText("Confirmed")).toBeVisible();
  });

  it("opens the next booking's cancel question on its card", async () => {
    const { next, user } = await renderDashboard();
    await user.click(tab(/^Past/));

    await user.click(
      within(nextBooking()).getByRole("button", {
        name: `Cancel next booking ${formatReference(next.reference)}`,
      }),
    );

    expect(tab(/^Upcoming/)).toHaveAttribute("aria-selected", "true");
    const card = cardOf(next.reference);
    expect(
      within(card).getByRole("button", { name: "Yes, cancel booking" }),
    ).toBeInTheDocument();
    // The question takes focus, so the guest lands on it.
    expect(card).toContainElement(document.activeElement as HTMLElement);
    expect(document.activeElement).not.toBe(
      within(card).getByRole("heading", { name: NEXT_HEADING }),
    );
  });

  it("opens the next booking's change form on its card, and focuses it", async () => {
    const { next, user } = await renderDashboard();

    await user.click(
      within(nextBooking()).getByRole("button", {
        name: `Change next booking ${formatReference(next.reference)}`,
      }),
    );

    const card = cardOf(next.reference);
    expect(
      within(card).getByRole("button", { name: "Find times" }),
    ).toBeInTheDocument();
    expect(
      within(card).getByRole("heading", { name: NEXT_HEADING }),
    ).toHaveFocus();
  });

  it("offers each upcoming booking for the calendar", async () => {
    const { next, later } = await renderDashboard();

    for (const { reference } of [next, later]) {
      expect(
        within(cardOf(reference)).getByRole("button", {
          name: `Add booking ${formatReference(reference)} to your calendar`,
        }),
      ).toBeInTheDocument();
    }
  });

  it("shows each booking's own history, afresh once it has changed", async () => {
    const { next, user } = await renderDashboard();
    const reference = formatReference(next.reference);

    await user.click(within(cardOf(next.reference)).getByText("History"));
    expect(
      within(
        await within(cardOf(next.reference)).findByRole("list"),
      ).getAllByRole("listitem"),
    ).toHaveLength(1);

    await user.click(
      screen.getByRole("button", { name: `Cancel booking ${reference}` }),
    );
    await user.click(
      screen.getByRole("button", { name: "Yes, cancel booking" }),
    );
    await screen.findByRole("tab", { name: "Cancelled 2" });

    // On its new tab, closed, and loaded afresh on opening.
    const card = cardOf(next.reference);
    expect(within(card).queryByRole("list")).not.toBeInTheDocument();
    await user.click(within(card).getByText("History"));
    const items = within(await within(card).findByRole("list")).getAllByRole(
      "listitem",
    );
    expect(items.map((item) => item.textContent?.split("·")[0])).toEqual([
      "Booked",
      "Cancelled",
    ]);
  });
});
