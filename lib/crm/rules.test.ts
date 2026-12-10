import { describe, expect, it } from "vitest";

import { guestTags } from "@/lib/db/schema";

import {
  containsPattern,
  formatGuestCursor,
  GUEST_QUERY_MAX,
  guestDirectoryHref,
  parseGuestCursor,
  parseGuestQuery,
  tagBadges,
  GUEST_TAG_LABELS,
  GUEST_TAGS,
  guestBadges,
  guestProfileHref,
  NOTE_EMPTY_MESSAGE,
  NOTE_MAX,
  NOTE_TOO_LONG_MESSAGE,
  ordinal,
  parseGuestProfileId,
  parseGuestTag,
  validateNoteBody,
} from "./rules";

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

describe("guest tags", () => {
  it("are the database's, each with a label", () => {
    expect(GUEST_TAGS).toEqual(guestTags);
    expect(Object.keys(GUEST_TAG_LABELS)).toEqual([...GUEST_TAGS]);
  });

  it("are read from a form, refusing anything else", () => {
    expect(parseGuestTag("do_not_book")).toBe("do_not_book");
    expect(parseGuestTag("VIP")).toBeNull();
    expect(parseGuestTag(undefined)).toBeNull();
  });
});

describe("validateNoteBody", () => {
  it("trims a note", () => {
    expect(validateNoteBody("  Birthday  ")).toEqual({ body: "Birthday" });
  });

  it.each([["   "], [""], [undefined]])(
    "refuses an empty note (%j)",
    (body) => {
      expect(validateNoteBody(body)).toEqual({ error: NOTE_EMPTY_MESSAGE });
    },
  );

  it("accepts the longest note and refuses a longer one", () => {
    expect(validateNoteBody("a".repeat(NOTE_MAX))).toEqual({
      body: "a".repeat(NOTE_MAX),
    });
    expect(validateNoteBody("a".repeat(NOTE_MAX + 1))).toEqual({
      error: NOTE_TOO_LONG_MESSAGE,
    });
  });
});

describe("ordinal", () => {
  it.each([
    [1, "1st"],
    [2, "2nd"],
    [3, "3rd"],
    [4, "4th"],
    [11, "11th"],
    [12, "12th"],
    [13, "13th"],
    [21, "21st"],
    [22, "22nd"],
    [111, "111th"],
    [101, "101st"],
  ])("writes %i as %s", (n, text) => {
    expect(ordinal(n)).toBe(text);
  });
});

describe("guestBadges", () => {
  it("calls a guest with no visits before a first visit, and says nothing of no-shows they never had", () => {
    expect(
      guestBadges({ tags: [], visitsBefore: 0, noShowsBefore: 0 }),
    ).toEqual([{ label: "First visit", tone: "info" }]);
  });

  it("puts tags to act on first, then the others, the visit and past no-shows", () => {
    expect(
      guestBadges({
        tags: ["vip", "allergy", "do_not_book"],
        visitsBefore: 2,
        noShowsBefore: 1,
      }),
    ).toEqual([
      { label: "Allergy", tone: "alert" },
      { label: "Do not book", tone: "alert" },
      { label: "VIP", tone: "info" },
      { label: "3rd visit", tone: "info" },
      { label: "1 past no-show", tone: "warning" },
    ]);
    expect(
      guestBadges({ tags: [], visitsBefore: 0, noShowsBefore: 2 }).at(-1),
    ).toEqual({ label: "2 past no-shows", tone: "warning" });
  });
});

const ID = "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60";

describe("parseGuestQuery", () => {
  it("trims a search and collapses its spaces", () => {
    expect(parseGuestQuery("  Robin   Ash ")).toBe("Robin Ash");
  });

  it("cuts a long search", () => {
    expect(parseGuestQuery("a".repeat(500))).toHaveLength(GUEST_QUERY_MAX);
  });

  it("takes the first of a repeated parameter, and treats anything else as no search", () => {
    expect(parseGuestQuery(["robin", "sam"])).toBe("robin");
    expect(parseGuestQuery(undefined)).toBe("");
    expect(parseGuestQuery(42)).toBe("");
  });
});

describe("guest cursors", () => {
  it("round-trips through the URL", () => {
    const cursor = { lastVisit: "2026-11-02", id: ID };
    expect(parseGuestCursor(formatGuestCursor(cursor))).toEqual(cursor);
  });

  it("treats anything that isn't one as the first page", () => {
    expect(parseGuestCursor("2026-11-02")).toBeNull();
    expect(parseGuestCursor(`2026-11-02_not-an-id`)).toBeNull();
    expect(parseGuestCursor(`tomorrow_${ID}`)).toBeNull();
    expect(parseGuestCursor(undefined)).toBeNull();
  });
});

describe("guestDirectoryHref", () => {
  it("links the directory, a search, and a page of one", () => {
    expect(guestDirectoryHref()).toBe("/host/guests");
    expect(guestDirectoryHref({ query: "Robin Ash" })).toBe(
      "/host/guests?q=Robin+Ash",
    );
    expect(guestDirectoryHref({ query: "a&b", cursor: "2026-11-02_x" })).toBe(
      "/host/guests?q=a%26b&cursor=2026-11-02_x",
    );
  });
});

describe("containsPattern", () => {
  it("matches the search anywhere, with LIKE's wildcards and escape taken literally", () => {
    expect(containsPattern("robin")).toBe("%robin%");
    expect(containsPattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

describe("tagBadges", () => {
  it("puts the tags to act on first, as alerts", () => {
    expect(tagBadges(["vip", "regular", "allergy"])).toEqual([
      { label: "Allergy", tone: "alert" },
      { label: "VIP", tone: "info" },
      { label: "Regular", tone: "info" },
    ]);
    expect(tagBadges([])).toEqual([]);
  });
});
