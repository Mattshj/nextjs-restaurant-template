import { describe, expect, it } from "vitest";

import { parseNewStaffMember, type NewStaffMember } from "./staff-accounts";

const valid: NewStaffMember = {
  name: " Sam Host ",
  email: " Sam@Example.com ",
  role: "host",
  password: "a long enough password",
};

describe("parseNewStaffMember", () => {
  it("trims the name and stores the email in lower case", () => {
    expect(parseNewStaffMember(valid)).toEqual({
      name: "Sam Host",
      email: "sam@example.com",
      role: "host",
      password: "a long enough password",
    });
  });

  it.each([
    ["a blank name", { name: "  " }, "A name is required."],
    ["an email without a domain", { email: "sam@" }, "A valid email"],
    ["an unknown role", { role: "owner" }, "The role must be one of"],
    ["a short password", { password: "short" }, "The password must be"],
    [
      "a password over 128",
      { password: "x".repeat(129) },
      "The password must be",
    ],
  ])("rejects %s", (_, change, message) => {
    expect(() =>
      parseNewStaffMember({ ...valid, ...change } as NewStaffMember),
    ).toThrow(message);
  });
});
