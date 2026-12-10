import { describe, expect, it } from "vitest";

import { guestTags } from "@/lib/db/schema";

import {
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
