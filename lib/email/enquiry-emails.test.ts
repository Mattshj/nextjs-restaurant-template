import { describe, expect, it } from "vitest";

import { renderEnquiryEmail } from "./enquiry-emails";

describe("renderEnquiryEmail", () => {
  const email = renderEnquiryEmail({
    name: "Alex Doe",
    locationId: "old-town",
    date: "2027-02-12",
    partySize: 24,
  });

  it("repeats what the enquiry was for", () => {
    expect(email.subject).toBe(
      "We have your private dining enquiry: Hearthwick Old Town",
    );
    expect(email.text).toContain("Hi Alex Doe,");
    expect(email.text).toContain("Where:  Hearthwick Old Town");
    expect(email.text).toContain("When:   Friday 12 February 2027");
    expect(email.text).toContain("Group:  24 guests");
  });

  it("says nothing is booked, and what to do if it wasn't them", () => {
    expect(email.text).toContain("This isn't a booking");
    expect(email.text).toContain("you can ignore this email");
  });
});
