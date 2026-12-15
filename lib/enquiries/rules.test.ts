import { describe, expect, it } from "vitest";

import { enquiryStatuses } from "@/lib/db/schema";

import {
  enquiriesHref,
  ENQUIRY_MESSAGE_MAX,
  ENQUIRY_STATUSES,
  EVENT_DATE_PAST_MESSAGE,
  EVENT_DATE_TOO_FAR_MESSAGE,
  eventDateError,
  formatEnquiryCursor,
  parseEnquiryCursor,
  parseEnquiryId,
  parseEnquiryStatus,
  validateEnquiry,
  type EnquiryFields,
} from "./rules";

const TODAY = "2026-12-04";
const ID = "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60";

const fields: EnquiryFields = {
  date: "2027-02-12",
  partySize: "24",
  locationId: "old-town",
  budget: "",
  occasion: "",
  message: "",
  name: "Alex Doe",
  email: "alex@example.com",
  phone: "",
};

describe("validateEnquiry", () => {
  it("accepts the needed fields alone, with the rest as null", () => {
    expect(validateEnquiry(fields, TODAY)).toEqual({
      enquiry: {
        date: "2027-02-12",
        partySize: 24,
        locationId: "old-town",
        budget: null,
        occasion: null,
        message: null,
        name: "Alex Doe",
        email: "alex@example.com",
        phone: null,
      },
    });
  });

  it("tidies what was typed", () => {
    const { enquiry } = validateEnquiry(
      {
        ...fields,
        partySize: " 24 ",
        name: "  Alex\r\n  Doe ",
        email: " alex@example.com ",
        phone: " 416 555 0123 ",
        budget: "about 60  a head",
        occasion: " \n ",
        // A posted form ends lines with \r\n, and text can hold a null.
        message: "\r\nTwo coeliacs.\r\n\r\nA ramp, please.\0\r\n",
      },
      TODAY,
    );

    expect(enquiry).toMatchObject({
      partySize: 24,
      name: "Alex Doe",
      email: "alex@example.com",
      phone: "416 555 0123",
      budget: "about 60 a head",
      occasion: null,
      message: "Two coeliacs.\n\nA ramp, please.",
    });
  });

  it("asks for every needed field at once", () => {
    const { errors } = validateEnquiry(
      {
        ...fields,
        date: "",
        partySize: " ",
        locationId: "",
        name: "\n",
        email: "",
      },
      TODAY,
    );

    expect(Object.keys(errors ?? {}).sort()).toEqual([
      "date",
      "email",
      "locationId",
      "name",
      "partySize",
    ]);
  });

  it.each([
    ["date", "2027-02-30"],
    ["date", "next Friday"],
    ["date", "2026-12-03"],
    ["partySize", "1"],
    ["partySize", "0"],
    ["partySize", "-4"],
    ["partySize", "12.5"],
    ["partySize", "1000"],
    ["partySize", "a dozen"],
    ["locationId", "uptown"],
    ["budget", "x".repeat(101)],
    ["occasion", "x".repeat(101)],
    ["message", "x".repeat(1001)],
    ["name", "x".repeat(101)],
    ["email", "alex@example"],
    ["email", `${"x".repeat(250)}@example.com`],
    ["phone", "12345"],
    ["phone", "call me"],
    ["phone", `${"1 ".repeat(15)}1`],
  ] as const)("refuses %s: %s", (field, value) => {
    const { errors } = validateEnquiry({ ...fields, [field]: value }, TODAY);

    expect(Object.keys(errors ?? {})).toEqual([field]);
  });

  it("accepts text right up to the limits, counting a line break once", () => {
    const message = `${"x".repeat(ENQUIRY_MESSAGE_MAX - 2)}\r\nx`;

    expect(
      validateEnquiry({ ...fields, message }, TODAY).errors,
    ).toBeUndefined();
  });

  it("leaves the day to the server when it isn't told today", () => {
    expect(
      validateEnquiry({ ...fields, date: "2020-01-01" }).errors,
    ).toBeUndefined();
  });
});

describe("eventDateError", () => {
  it.each([
    ["2026-12-04", null],
    ["2028-12-04", null],
    ["2026-12-03", EVENT_DATE_PAST_MESSAGE],
    ["2028-12-05", EVENT_DATE_TOO_FAR_MESSAGE],
  ])("%s → %s", (date, expected) => {
    expect(eventDateError(date, TODAY)).toBe(expected);
  });
});

describe("statuses", () => {
  it("are the same here and in the database", () => {
    expect(ENQUIRY_STATUSES).toEqual(enquiryStatuses);
  });

  it.each([
    ["new", "new"],
    ["closed", "closed"],
    ["NEW", null],
    [["new"], null],
    [undefined, null],
  ])("parses %j as %j", (value, expected) => {
    expect(parseEnquiryStatus(value)).toBe(expected);
  });
});

describe("parseEnquiryId", () => {
  it.each([
    [ID.toUpperCase(), ID],
    ["1", null],
    [null, null],
  ])("parses %j as %j", (value, expected) => {
    expect(parseEnquiryId(value)).toBe(expected);
  });
});

describe("cursors", () => {
  it.each([true, false])("survive the URL (new: %s)", (isNew) => {
    const cursor = { isNew, id: ID };

    expect(parseEnquiryCursor(formatEnquiryCursor(cursor))).toEqual(cursor);
  });

  it.each([undefined, "", ID, `maybe_${ID}`, "new_1", [`new_${ID}`]])(
    "reads %j as the first page",
    (value) => {
      expect(parseEnquiryCursor(value)).toBeNull();
    },
  );
});

describe("enquiriesHref", () => {
  it.each([
    [{}, "/host/enquiries"],
    [{ status: null }, "/host/enquiries"],
    [{ status: "new" as const }, "/host/enquiries?status=new"],
    [
      { status: "new" as const, cursor: `new_${ID}` },
      `/host/enquiries?status=new&cursor=new_${ID}`,
    ],
  ])("%j → %s", (options, expected) => {
    expect(enquiriesHref(options)).toBe(expected);
  });
});
