import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEnquiry } from "@/lib/db/enquiries";
import {
  ENQUIRY_FAILED_MESSAGE,
  EVENT_DATE_PAST_MESSAGE,
  EventDateError,
  TOO_MANY_ENQUIRIES_MESSAGE,
} from "@/lib/enquiries/rules";

import { sendEnquiryAction } from "./actions";

const consume = vi.fn<(key: string) => Promise<boolean>>();
vi.mock("@/lib/services", () => ({
  getEnquiryRateLimiter: () => ({ consume }),
}));
vi.mock("@/lib/client-key", () => ({ getClientKey: async () => "client" }));
vi.mock("@/lib/db", () => ({ getDb: () => "db" }));
vi.mock("@/lib/db/enquiries", () => ({ createEnquiry: vi.fn() }));

const typed = {
  date: "2027-02-12",
  partySize: "24",
  locationId: "old-town",
  budget: "about 60 a head",
  occasion: "",
  message: "",
  name: "Alex Doe",
  email: "alex@example.com",
  phone: "",
};

beforeEach(() => {
  consume.mockReset().mockResolvedValue(true);
  vi.mocked(createEnquiry).mockReset();
});

describe("sendEnquiryAction", () => {
  it("saves the enquiry and repeats back what it was for", async () => {
    expect(await sendEnquiryAction(typed)).toEqual({
      status: "sent",
      enquiry: {
        name: "Alex Doe",
        email: "alex@example.com",
        locationId: "old-town",
        date: "2027-02-12",
        partySize: 24,
      },
    });
    expect(consume).toHaveBeenCalledWith("client");
    expect(createEnquiry).toHaveBeenCalledWith(
      "db",
      expect.objectContaining({ budget: "about 60 a head", phone: null }),
    );
  });

  it("says what to fix, and doesn't count it", async () => {
    expect(await sendEnquiryAction({ ...typed, partySize: "lots" })).toEqual({
      status: "error",
      errors: { partySize: expect.any(String) },
      message: null,
    });
    expect(consume).not.toHaveBeenCalled();
    expect(createEnquiry).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "text", [], { name: 7, email: {} }])(
    "treats anything that isn't text as empty: %j",
    async (input) => {
      expect(await sendEnquiryAction(input)).toMatchObject({
        status: "error",
        errors: { name: expect.any(String), email: expect.any(String) },
      });
      expect(createEnquiry).not.toHaveBeenCalled();
    },
  );

  it("refuses a client over the limit", async () => {
    consume.mockResolvedValue(false);

    expect(await sendEnquiryAction(typed)).toMatchObject({
      status: "error",
      errors: {},
      message: TOO_MANY_ENQUIRIES_MESSAGE,
    });
    expect(createEnquiry).not.toHaveBeenCalled();
  });

  it("puts a date that's past at the location under the date", async () => {
    vi.mocked(createEnquiry).mockRejectedValue(
      new EventDateError(EVENT_DATE_PAST_MESSAGE),
    );

    expect(await sendEnquiryAction(typed)).toMatchObject({
      status: "error",
      errors: { date: EVENT_DATE_PAST_MESSAGE },
      message: null,
    });
  });

  it("keeps the details private when saving fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createEnquiry).mockRejectedValue(new Error("connection lost"));

    const result = await sendEnquiryAction(typed);

    expect(result).toMatchObject({
      status: "error",
      message: ENQUIRY_FAILED_MESSAGE,
    });
    expect(JSON.stringify(result)).not.toContain("connection lost");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
