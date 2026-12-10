import { describe, expect, it } from "vitest";

import { bookAgainHref } from "./site";

describe("bookAgainHref", () => {
  it("opens the booking panel with the location and party size chosen", () => {
    expect(bookAgainHref({ locationId: "old-town", partySize: 6 })).toBe(
      "/?location=old-town&party=6#book",
    );
  });
});
