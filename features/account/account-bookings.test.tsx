import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addDays } from "date-fns";
import { describe, expect, it, vi } from "vitest";

import { formatReference, toIsoDate } from "@/lib/booking";
import { createMockBookingService } from "@/lib/mock/bookings";
import type { ManagedBooking } from "@/lib/types";

import { AccountBookings } from "./account-bookings";

// The default service calls the account Server Actions; every test here
// injects the in-memory mock instead.
vi.mock("./actions", () => ({
  cancelAccountBookingAction: vi.fn(),
  changeAccountBookingAction: vi.fn(),
  findTimesForAccountChangeAction: vi.fn(),
}));

const email = "alex@example.com";

/** A mock service with two bookings for Alex next week, one cancelled. */
async function serviceWithBookings() {
  const service = createMockBookingService({ delayMs: 0 });
  const request = {
    locationId: "riverside" as const,
    date: toIsoDate(addDays(new Date(), 7)),
    partySize: 2,
  };
  const [first, second] = await service.getAvailability(request);
  const book = async (time: string) =>
    service.confirmBooking((await service.holdTable({ ...request, time })).id, {
      name: "Alex Doe",
      email,
      phone: "416 555 0199",
      notes: "",
    });
  const upcoming = await book(first.time);
  const cancelled = await book(second.time);
  await service.cancelBooking({ reference: cancelled.reference, email });
  return { service, upcoming, cancelled };
}

function section(name: string) {
  return screen.getByRole("region", { name });
}

describe("AccountBookings", () => {
  it("shows an empty state that leads to booking", () => {
    render(<AccountBookings bookings={[]} email={email} />);

    expect(screen.getByText(/No bookings made with/)).toHaveTextContent(
      `No bookings made with ${email} yet.`,
    );
    expect(screen.getByRole("link", { name: "Book a table" })).toHaveAttribute(
      "href",
      "/#book",
    );
  });

  it("lists upcoming bookings with change and cancel, and the rest without", async () => {
    const { service, upcoming, cancelled } = await serviceWithBookings();
    const bookings = await service.listBookingsForEmail(email);
    render(
      <AccountBookings bookings={bookings} email={email} service={service} />,
    );

    const next = section("Upcoming");
    expect(
      within(next).getByText(formatReference(upcoming.reference)),
    ).toBeInTheDocument();
    expect(within(next).getByText("Confirmed")).toBeInTheDocument();
    expect(
      within(next).getByRole("button", {
        name: `Change booking ${formatReference(upcoming.reference)}`,
      }),
    ).toBeInTheDocument();

    const earlier = section("Past and cancelled");
    expect(
      within(earlier).getByText(formatReference(cancelled.reference)),
    ).toBeInTheDocument();
    expect(within(earlier).getByText("Cancelled")).toBeInTheDocument();
    expect(within(earlier).queryByRole("button")).not.toBeInTheDocument();
  });

  it("cancels an upcoming booking after asking, and moves it down", async () => {
    const { service, upcoming } = await serviceWithBookings();
    const cancel = vi.spyOn(service, "cancelBooking");
    const user = userEvent.setup();
    render(
      <AccountBookings
        bookings={await service.listBookingsForEmail(email)}
        email={email}
        service={service}
      />,
    );
    const reference = formatReference(upcoming.reference);

    await user.click(
      screen.getByRole("button", { name: `Cancel booking ${reference}` }),
    );
    await user.click(
      screen.getByRole("button", { name: "Yes, cancel booking" }),
    );

    expect(cancel).toHaveBeenCalledWith({
      reference: upcoming.reference,
      email,
    });
    expect(await screen.findByText("Nothing coming up.")).toBeInTheDocument();
    const earlier = section("Past and cancelled");
    expect(within(earlier).getAllByText("Cancelled")).toHaveLength(2);
    // The notice and focus follow the booking to its new place.
    const card = within(earlier)
      .getByText(reference)
      .closest("article") as HTMLElement;
    expect(within(card).getByRole("status")).toHaveTextContent(
      "Your booking has been cancelled and the table released.",
    );
    expect(within(card).getByRole("heading", { level: 3 })).toHaveFocus();
  });

  it("keeps a booking when the guest changes their mind", async () => {
    const { service, upcoming } = await serviceWithBookings();
    const cancel = vi.spyOn(service, "cancelBooking");
    const user = userEvent.setup();
    const bookings: ManagedBooking[] =
      await service.listBookingsForEmail(email);
    render(
      <AccountBookings bookings={bookings} email={email} service={service} />,
    );

    await user.click(
      screen.getByRole("button", {
        name: `Cancel booking ${formatReference(upcoming.reference)}`,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Keep booking" }));

    expect(cancel).not.toHaveBeenCalled();
    expect(within(section("Upcoming")).getByText("Confirmed")).toBeVisible();
  });

  it("offers upcoming bookings for the calendar, and past ones to book again", async () => {
    const { service, upcoming, cancelled } = await serviceWithBookings();
    const bookings = await service.listBookingsForEmail(email);
    render(
      <AccountBookings bookings={bookings} email={email} service={service} />,
    );

    expect(
      screen.getByRole("button", {
        name: `Add booking ${formatReference(upcoming.reference)} to your calendar`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /to your calendar$/ }),
    ).toHaveLength(1);
    expect(
      screen.getByRole("link", { name: "Book again at Riverside" }),
    ).toHaveAttribute(
      "href",
      `/?location=riverside&party=${cancelled.request.partySize}#book`,
    );
  });
});
