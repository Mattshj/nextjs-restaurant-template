import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BOOKING_NOT_FOUND_MESSAGE,
  BOOKING_STARTED_MESSAGE,
  formatReference,
} from "@/lib/booking";
import { createMockBookingService } from "@/lib/mock/bookings";
import type { BookingService, ManageBookingService } from "@/lib/types";

import { CHOOSE_TIME_MESSAGE } from "./change-booking-form";
import {
  BOOKING_CANCELLED_NOTICE,
  BOOKING_CHANGED_NOTICE,
  ManageBooking,
} from "./manage-booking";

// Only Date is faked, so user-event and Radix timers keep running.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 25, 12, 0)); // Wed 25 Nov 2026, noon
});

afterEach(() => {
  vi.useRealTimers();
});

const EMAIL = "alex@example.com";

/** A mock service with one confirmed booking at Riverside, Fri 27 Nov. */
async function serviceWithBooking() {
  const service = createMockBookingService({ delayMs: 0 });
  const request = {
    locationId: "riverside",
    date: "2026-11-27",
    partySize: 2,
  } as const;
  const [first] = await service.getAvailability(request);
  const hold = await service.holdTable({ ...request, time: first.time });
  const booking = await service.confirmBooking(hold.id, {
    name: "Alex Doe",
    email: EMAIL,
    phone: "416 555 0199",
    notes: "",
  });
  return { service, booking };
}

function renderManage(
  service: ManageBookingService | BookingService,
  initialReference?: string,
) {
  const user = userEvent.setup();
  render(
    <ManageBooking service={service} initialReference={initialReference} />,
  );
  return { user };
}

async function findBooking(
  user: ReturnType<typeof userEvent.setup>,
  reference: string,
  email = EMAIL,
) {
  await user.type(screen.getByLabelText("Booking reference"), reference);
  await user.type(screen.getByLabelText("Email"), email);
  await user.click(screen.getByRole("button", { name: "Find booking" }));
}

describe("ManageBooking", () => {
  describe("finding a booking", () => {
    it("explains each missing field and focuses the first", async () => {
      const { service } = await serviceWithBooking();
      const { user } = renderManage(service);

      await user.click(screen.getByRole("button", { name: "Find booking" }));

      expect(
        screen.getByText(
          "Enter the 6-character reference from your confirmation, e.g. HW-7K3Q9P.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Enter the email you booked with."),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("Booking reference")).toHaveFocus();
      expect(screen.getByLabelText("Booking reference")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
    });

    it("says nothing matched, without saying which part was wrong", async () => {
      const { service, booking } = await serviceWithBooking();
      const { user } = renderManage(service);

      await findBooking(user, booking.reference, "someone@example.com");

      expect(await screen.findByRole("alert")).toHaveTextContent(
        BOOKING_NOT_FOUND_MESSAGE,
      );
    });

    it("shows the booking, prefilled from the link, and focuses its heading", async () => {
      const { service, booking } = await serviceWithBooking();
      const { user } = renderManage(service, booking.reference);

      expect(screen.getByLabelText("Booking reference")).toHaveValue(
        booking.reference,
      );
      await user.type(screen.getByLabelText("Email"), EMAIL);
      await user.click(screen.getByRole("button", { name: "Find booking" }));

      const heading = await screen.findByRole("heading", {
        name: `Booking ${formatReference(booking.reference)}`,
      });
      await waitFor(() => expect(heading).toHaveFocus());
      expect(screen.getByText("Confirmed")).toBeInTheDocument();
      expect(screen.getByText("Riverside")).toBeInTheDocument();
      expect(screen.getByText("Friday 27 November 2026")).toBeInTheDocument();
      expect(screen.getByText("2 guests")).toBeInTheDocument();
    });

    it("goes back to the lookup form to find another booking", async () => {
      const { service, booking } = await serviceWithBooking();
      const { user } = renderManage(service);
      await findBooking(user, booking.reference);

      await user.click(
        await screen.findByRole("button", { name: "Find another booking" }),
      );

      expect(
        screen.getByRole("heading", { name: "Find your booking" }),
      ).toBeInTheDocument();
    });

    it("offers no changes once the booking has started", async () => {
      const { service, booking } = await serviceWithBooking();
      const [hours, minutes] = booking.request.time.split(":").map(Number);
      vi.setSystemTime(new Date(2026, 10, 27, hours, minutes + 5));
      const { user } = renderManage(service);

      await findBooking(user, booking.reference);

      expect(
        await screen.findByText(BOOKING_STARTED_MESSAGE),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Change booking" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Cancel booking" }),
      ).not.toBeInTheDocument();
    });
  });

  describe("cancelling", () => {
    it("asks first, and keeping the booking changes nothing", async () => {
      const { service, booking } = await serviceWithBooking();
      const { user } = renderManage(service);
      await findBooking(user, booking.reference);

      await user.click(
        await screen.findByRole("button", { name: "Cancel booking" }),
      );
      await waitFor(() =>
        expect(
          screen.getByRole("heading", { name: "Cancel this booking?" }),
        ).toHaveFocus(),
      );
      await user.click(screen.getByRole("button", { name: "Keep booking" }));

      expect(
        screen.queryByRole("heading", { name: "Cancel this booking?" }),
      ).not.toBeInTheDocument();
      expect(screen.getByText("Confirmed")).toBeInTheDocument();
    });

    it("cancels the booking and says so", async () => {
      const { service, booking } = await serviceWithBooking();
      const { user } = renderManage(service);
      await findBooking(user, booking.reference);

      await user.click(
        await screen.findByRole("button", { name: "Cancel booking" }),
      );
      await user.click(
        screen.getByRole("button", { name: "Yes, cancel booking" }),
      );

      expect(await screen.findByRole("status")).toHaveTextContent(
        BOOKING_CANCELLED_NOTICE,
      );
      expect(screen.getByText("Cancelled")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Change booking" }),
      ).not.toBeInTheDocument();
      await expect(
        service.findBooking({ reference: booking.reference, email: EMAIL }),
      ).resolves.toMatchObject({ status: "cancelled" });
    });
  });

  describe("changing", () => {
    it("moves the booking to another time", async () => {
      const { service, booking } = await serviceWithBooking();
      const { user } = renderManage(service);
      await findBooking(user, booking.reference);

      await user.click(
        await screen.findByRole("button", { name: "Change booking" }),
      );
      await user.click(screen.getByRole("button", { name: "More guests" }));
      await user.click(screen.getByRole("button", { name: "Find times" }));
      const times = await screen.findAllByRole("radio");
      // The booking's own time is offered too, since its table counts as free.
      expect(times.length).toBeGreaterThan(1);
      await user.click(times[1]);
      await user.click(screen.getByRole("button", { name: "Save changes" }));

      expect(await screen.findByRole("status")).toHaveTextContent(
        BOOKING_CHANGED_NOTICE,
      );
      expect(screen.getByText("3 guests")).toBeInTheDocument();
      const moved = await service.findBooking({
        reference: booking.reference,
        email: EMAIL,
      });
      expect(moved.request).toMatchObject({ partySize: 3 });
      expect(moved.request.time).not.toBe(booking.request.time);
    });

    it("asks for a time before saving", async () => {
      const { service, booking } = await serviceWithBooking();
      const { user } = renderManage(service);
      await findBooking(user, booking.reference);

      await user.click(
        await screen.findByRole("button", { name: "Change booking" }),
      );
      await user.click(screen.getByRole("button", { name: "Find times" }));
      await user.click(
        await screen.findByRole("button", { name: "Save changes" }),
      );

      expect(screen.getByRole("alert")).toHaveTextContent(CHOOSE_TIME_MESSAGE);
    });

    it("keeps the current booking when the guest backs out", async () => {
      const { service, booking } = await serviceWithBooking();
      const { user } = renderManage(service);
      await findBooking(user, booking.reference);

      await user.click(
        await screen.findByRole("button", { name: "Change booking" }),
      );
      await user.click(
        screen.getByRole("button", { name: "Keep current booking" }),
      );

      expect(
        screen.queryByRole("heading", { name: "Change your booking" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Change booking" }),
      ).toBeInTheDocument();
    });
  });
});
