import { describe, expect, it } from "vitest";

import { renderBookingEmail } from "./booking-emails";

const details = {
  reference: "7K3Q9P",
  guestName: "Alex Doe",
  locationId: "riverside",
  date: "2026-12-04",
  time: "19:30",
  partySize: 4,
};
const siteUrl = new URL("https://hearthwick.example");

describe("renderBookingEmail", () => {
  it("confirms the booking with everything the guest needs to find it again", () => {
    const email = renderBookingEmail("booking_confirmed", details, siteUrl);

    expect(email.subject).toBe(
      "Booked: Hearthwick Riverside, Friday 4 December 2026, 7:30 pm",
    );
    expect(email.text).toBe(
      [
        "Hi Alex Doe,",
        "",
        "Your table is booked.",
        "",
        "Where:      Hearthwick Riverside",
        "When:       Friday 4 December 2026, 7:30 pm",
        "Party:      4 guests",
        "Reference:  HW-7K3Q9P",
        "",
        "To change or cancel, go to https://hearthwick.example/manage-booking and enter your reference and this email address.",
        "",
        "Hearthwick",
        "",
      ].join("\n"),
    );
  });

  it("gives the new details of a changed booking", () => {
    const email = renderBookingEmail(
      "booking_changed",
      { ...details, time: "20:00", partySize: 1 },
      siteUrl,
    );

    expect(email.subject).toBe(
      "Changed: Hearthwick Riverside, Friday 4 December 2026, 8:00 pm",
    );
    expect(email.text).toContain(
      "Your booking has been changed. Here are the new details.",
    );
    expect(email.text).toContain("Party:      1 guest");
    expect(email.text).toContain("/manage-booking");
  });

  it("confirms a cancellation and points to booking again instead", () => {
    const email = renderBookingEmail("booking_cancelled", details, siteUrl);

    expect(email.subject).toMatch(/^Cancelled: Hearthwick Riverside, /);
    expect(email.text).toContain("Your booking has been cancelled.");
    expect(email.text).toContain(
      "To book again, go to https://hearthwick.example/",
    );
    expect(email.text).not.toContain("manage-booking");
  });

  it("keeps links under a site that lives in a sub-path", () => {
    const email = renderBookingEmail(
      "booking_confirmed",
      details,
      new URL("https://example.com/hearthwick"),
    );

    expect(email.text).toContain(
      "https://example.com/hearthwick/manage-booking",
    );
  });
});
