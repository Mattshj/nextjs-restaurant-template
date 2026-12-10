import { describe, expect, it } from "vitest";

import {
  NEW_PASSWORD_LENGTH_MESSAGE,
  PASSWORDS_DIFFER_MESSAGE,
  SIGN_UP_MISSING_MESSAGE,
  validateGuestPreferences,
  validateGuestProfile,
  validateNewGuest,
  validateNewPassword,
} from "./rules";

const alex = {
  name: "Alex Doe",
  email: "alex@example.com",
  password: "correct horse battery",
};

describe("validateNewGuest", () => {
  it("trims the name and email and puts the email in lower case", () => {
    expect(
      validateNewGuest({
        ...alex,
        name: "  Alex Doe ",
        email: " Alex@Example.COM ",
      }),
    ).toEqual({ guest: alex });
  });

  it("keeps the password exactly as typed", () => {
    const password = "  spaces count  ";

    expect(validateNewGuest({ ...alex, password })).toEqual({
      guest: { ...alex, password },
    });
  });

  it.each([
    ["a blank name", { name: "  " }, SIGN_UP_MISSING_MESSAGE],
    ["no email", { email: "" }, SIGN_UP_MISSING_MESSAGE],
    ["no password", { password: "" }, SIGN_UP_MISSING_MESSAGE],
    [
      "a name over 100 characters",
      { name: "A".repeat(101) },
      "Use 100 characters or fewer for your name.",
    ],
    [
      "an email without a dot in the domain",
      { email: "alex@example" },
      "Enter an email address like name@example.com.",
    ],
    [
      "an email over 254 characters",
      { email: `${"a".repeat(250)}@x.io` },
      "Enter an email address like name@example.com.",
    ],
    [
      "an 11-character password",
      { password: "a".repeat(11) },
      "Choose a password of 12 to 128 characters.",
    ],
    [
      "a 129-character password",
      { password: "a".repeat(129) },
      "Choose a password of 12 to 128 characters.",
    ],
  ])("refuses %s", (_, change, error) => {
    expect(validateNewGuest({ ...alex, ...change })).toEqual({ error });
  });

  it.each([12, 128])("accepts a %i-character password", (length) => {
    const password = "a".repeat(length);

    expect(validateNewGuest({ ...alex, password })).toEqual({
      guest: { ...alex, password },
    });
  });
});

describe("validateNewPassword", () => {
  const password = "correct horse battery";

  it("accepts a password of 12 to 128 characters typed twice", () => {
    expect(validateNewPassword(password, password)).toBeUndefined();
    expect(validateNewPassword("a".repeat(12), "a".repeat(12))).toBeUndefined();
    expect(
      validateNewPassword("a".repeat(128), "a".repeat(128)),
    ).toBeUndefined();
  });

  it.each([
    ["11 characters", "a".repeat(11)],
    ["129 characters", "a".repeat(129)],
  ])("refuses %s", (_, short) => {
    expect(validateNewPassword(short, short)).toBe(NEW_PASSWORD_LENGTH_MESSAGE);
  });

  it("refuses a confirmation that differs", () => {
    expect(validateNewPassword(password, `${password} `)).toBe(
      PASSWORDS_DIFFER_MESSAGE,
    );
  });
});

describe("validateGuestProfile", () => {
  it("trims the name and phone", () => {
    expect(
      validateGuestProfile({ name: " Alex Doe ", phone: " 416 555 0199 " }),
    ).toEqual({ profile: { name: "Alex Doe", phone: "416 555 0199" } });
  });

  it("keeps no phone as null", () => {
    expect(validateGuestProfile({ name: "Alex Doe", phone: "  " })).toEqual({
      profile: { name: "Alex Doe", phone: null },
    });
  });

  it.each([
    ["a blank name", { name: " ", phone: "" }, "Enter your name."],
    [
      "a name over 100 characters",
      { name: "A".repeat(101), phone: "" },
      "Use 100 characters or fewer for your name.",
    ],
    [
      "a phone with letters",
      { name: "Alex", phone: "call me" },
      "Enter a phone number with 7 to 15 digits, or leave it empty.",
    ],
    [
      "a phone over 30 characters",
      // 11 digits, so only its length is wrong.
      { name: "Alex", phone: "1  2  3  4  5  6  7  8  9  0  1" },
      "Enter a phone number with 7 to 15 digits, or leave it empty.",
    ],
  ])("refuses %s", (_, input, error) => {
    expect(validateGuestProfile(input)).toEqual({ error });
  });
});

describe("validateGuestPreferences", () => {
  it("reads a ticked box and chosen values", () => {
    expect(
      validateGuestPreferences({
        reminderEmails: "on",
        defaultPartySize: "4",
        favouriteLocationId: "riverside",
      }),
    ).toEqual({
      preferences: {
        reminderEmails: true,
        defaultPartySize: 4,
        favouriteLocationId: "riverside",
      },
    });
  });

  it("reads an unticked box and empty choices as no preference", () => {
    expect(
      validateGuestPreferences({
        reminderEmails: "",
        defaultPartySize: "",
        favouriteLocationId: "",
      }),
    ).toEqual({
      preferences: {
        reminderEmails: false,
        defaultPartySize: null,
        favouriteLocationId: null,
      },
    });
  });

  it.each(["0", "13", "2.5", "four"])(
    "refuses a party size of %j",
    (defaultPartySize) => {
      expect(
        validateGuestPreferences({
          reminderEmails: "on",
          defaultPartySize,
          favouriteLocationId: "",
        }),
      ).toEqual({ error: "Choose a party size from the list." });
    },
  );

  it("refuses a location that isn't one of ours", () => {
    expect(
      validateGuestPreferences({
        reminderEmails: "on",
        defaultPartySize: "",
        favouriteLocationId: "uptown",
      }),
    ).toEqual({ error: "Choose a location from the list." });
  });
});
