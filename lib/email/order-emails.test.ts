import { describe, expect, it } from "vitest";

import { renderOrderEmail } from "./order-emails";

const siteUrl = new URL("https://hearthwick.example/site");
const details = {
  reference: "7K3Q9P",
  guestName: "Alex Doe",
  locationId: "old-town",
  date: "2026-12-18",
  time: "18:15",
  items: [
    { name: "Hearth bread", quantity: 2 },
    { name: "Burnt honey tart", quantity: 1 },
  ],
};

describe("renderOrderEmail", () => {
  it("confirms an order: where, when, what, and that it's paid on collection", () => {
    const { subject, text } = renderOrderEmail(
      "order_confirmed",
      details,
      siteUrl,
    );

    expect(subject).toBe(
      "Order confirmed: Hearthwick Old Town, Friday 18 December 2026, 6:15 pm",
    );
    expect(text).toContain("You pay when you collect it.");
    expect(text).toContain("Reference:  PU-7K3Q9P");
    expect(text).toContain("2 x Hearth bread\n1 x Burnt honey tart");
    // Guests can't change orders themselves, so it says what to do.
    expect(text).toContain("can't be changed or cancelled online");
  });

  it("says the restaurant cancelled an order, with a link to order again", () => {
    const { subject, text } = renderOrderEmail(
      "order_cancelled",
      details,
      siteUrl,
    );

    expect(subject).toMatch(/^Order cancelled: /);
    expect(text).toContain("The restaurant has cancelled your pickup order");
    expect(text).toContain("https://hearthwick.example/site/order");
  });

  it("never mentions a price", () => {
    for (const kind of ["order_confirmed", "order_cancelled"] as const) {
      expect(renderOrderEmail(kind, details, siteUrl).text).not.toMatch(
        /\[PRICE\]|total/i,
      );
    }
  });
});
