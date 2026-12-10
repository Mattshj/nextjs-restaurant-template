import { describe, expect, it } from "vitest";

import { accountEmailKinds, bookingEmailKinds } from "@/lib/db/schema";

import { isBookingEmail, renderEmail } from "./render";

const siteUrl = new URL("https://hearthwick.example");
const bookingDetails = {
  reference: "7K3Q9P",
  guestName: "Alex Doe",
  locationId: "riverside",
  date: "2026-12-04",
  time: "19:30",
  partySize: 4,
};
const accountDetails = { name: "Alex Doe", url: null };

describe("isBookingEmail", () => {
  it.each(bookingEmailKinds)("is true for %s", (kind) => {
    expect(isBookingEmail({ kind, details: bookingDetails })).toBe(true);
  });

  it.each(accountEmailKinds)("is false for %s", (kind) => {
    expect(isBookingEmail({ kind, details: accountDetails })).toBe(false);
  });
});

describe("renderEmail", () => {
  it("renders a booking email from its booking details", () => {
    const email = renderEmail(
      { kind: "booking_confirmed", details: bookingDetails },
      siteUrl,
    );

    expect(email.subject).toMatch(/^Booked: Hearthwick Riverside, /);
    expect(email.text).toContain("HW-7K3Q9P");
  });

  it("renders an account email from its account details", () => {
    const email = renderEmail(
      { kind: "account_exists", details: accountDetails },
      siteUrl,
    );

    expect(email.subject).toBe("You already have a Hearthwick account");
    expect(email.text).toContain("Hi Alex Doe,");
  });
});
