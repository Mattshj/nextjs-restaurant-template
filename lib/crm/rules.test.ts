import { describe, expect, it } from "vitest";

import { guestProfileHref, parseGuestProfileId } from "./rules";

describe("parseGuestProfileId", () => {
  it("accepts a UUID, in lower case", () => {
    expect(parseGuestProfileId("0B5C6A3E-2F1D-4C8B-9E7A-1D2C3B4A5F60")).toBe(
      "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60",
    );
  });

  it.each([
    "",
    "alex@example.com",
    "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f6",
    "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60' or 1=1",
    undefined,
    42,
  ])("refuses %j", (value) => {
    expect(parseGuestProfileId(value)).toBeNull();
  });
});

describe("guestProfileHref", () => {
  it("is the staff page for the profile", () => {
    expect(guestProfileHref("abc")).toBe("/host/guests/abc");
  });
});
