import { describe, expect, it } from "vitest";

import {
  accountEmailKinds,
  bookingEmailKinds,
  orderEmailKinds,
} from "@/lib/db/schema";

import { isBookingEmail, isOrderEmail, renderEmail } from "./render";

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
const orderDetails = {
  reference: "7K3Q9P",
  guestName: "Alex Doe",
  locationId: "riverside",
  date: "2026-12-18",
  time: "18:15",
  items: [{ name: "Hearth bread", quantity: 2 }],
};

describe("isBookingEmail", () => {
  it.each(bookingEmailKinds)("is true for %s", (kind) => {
    expect(isBookingEmail({ kind, details: bookingDetails })).toBe(true);
  });

  it.each(accountEmailKinds)("is false for %s", (kind) => {
    expect(isBookingEmail({ kind, details: accountDetails })).toBe(false);
  });
});

describe("isOrderEmail", () => {
  it.each(orderEmailKinds)("is true for %s, which isn't a booking", (kind) => {
    const email = { kind, details: orderDetails };
    expect(isOrderEmail(email)).toBe(true);
    expect(isBookingEmail(email)).toBe(false);
  });

  it.each(accountEmailKinds)("is false for %s", (kind) => {
    expect(isOrderEmail({ kind, details: accountDetails })).toBe(false);
  });
});

describe("renderEmail", () => {
  it("renders an order email from its order details", () => {
    const email = renderEmail(
      { kind: "order_confirmed", details: orderDetails },
      siteUrl,
    );

    expect(email.subject).toMatch(/^Order confirmed: Hearthwick Riverside, /);
    expect(email.text).toContain("PU-7K3Q9P");
  });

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
