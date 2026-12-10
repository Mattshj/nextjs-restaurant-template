import { describe, expect, it } from "vitest";

import { SIGN_UP_MISSING_MESSAGE, validateNewGuest } from "./rules";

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
