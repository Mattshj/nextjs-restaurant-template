import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  changeEnquiryStatus,
  countEnquiries,
  listEnquiries,
} from "@/lib/db/enquiries";

import { getEnquiries, setEnquiryStatus } from "./index";
import { ENQUIRY_NOT_FOUND_MESSAGE } from "./rules";

const requireStaff = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({ requireStaff }));
vi.mock("@/lib/db", () => ({ getDb: () => "db" }));
vi.mock("@/lib/db/enquiries", () => ({
  changeEnquiryStatus: vi.fn(),
  countEnquiries: vi.fn(),
  listEnquiries: vi.fn(),
}));

const ID = "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60";
const counts = { new: 1, contacted: 0, confirmed: 0, closed: 0 };

beforeEach(() => {
  vi.mocked(requireStaff).mockReset().mockResolvedValue({ id: "sam" });
  vi.mocked(changeEnquiryStatus).mockReset();
  vi.mocked(countEnquiries).mockReset().mockResolvedValue(counts);
  vi.mocked(listEnquiries)
    .mockReset()
    .mockResolvedValue({ enquiries: [], next: null });
});

describe("getEnquiries", () => {
  it("checks the session before anything else", async () => {
    requireStaff.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(getEnquiries({})).rejects.toThrow("NEXT_REDIRECT");
    expect(countEnquiries).not.toHaveBeenCalled();
    expect(listEnquiries).not.toHaveBeenCalled();
  });

  it("lists a page for the URL's status and cursor", async () => {
    vi.mocked(listEnquiries).mockResolvedValue({
      enquiries: [],
      next: { isNew: false, id: ID },
    });

    expect(
      await getEnquiries({ status: "closed", cursor: `old_${ID}` }),
    ).toEqual({
      status: "closed",
      counts,
      enquiries: [],
      paged: true,
      next: `old_${ID}`,
    });
    expect(listEnquiries).toHaveBeenCalledWith("db", {
      status: "closed",
      after: { isNew: false, id: ID },
    });
  });

  it("ignores a status and cursor that aren't ones", async () => {
    const page = await getEnquiries({ status: "lost", cursor: "2" });

    expect(page).toMatchObject({ status: null, paged: false, next: null });
    expect(listEnquiries).toHaveBeenCalledWith("db", {
      status: null,
      after: null,
    });
  });
});

describe("setEnquiryStatus", () => {
  it("checks the session before anything else", async () => {
    requireStaff.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(
      setEnquiryStatus({ enquiryId: ID, from: "new", to: "contacted" }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(changeEnquiryStatus).not.toHaveBeenCalled();
  });

  it("makes the change as the signed-in member of staff", async () => {
    expect(
      await setEnquiryStatus({ enquiryId: ID, from: "new", to: "contacted" }),
    ).toBe("contacted");
    expect(changeEnquiryStatus).toHaveBeenCalledWith("db", {
      enquiryId: ID,
      from: "new",
      to: "contacted",
      staffId: "sam",
    });
  });

  it.each([
    { enquiryId: "1", from: "new", to: "contacted" },
    { enquiryId: ID, from: "new", to: "new" },
    { enquiryId: ID, from: "new", to: "lost" },
    { enquiryId: ID, from: undefined, to: "closed" },
  ])("refuses %j", async (input) => {
    await expect(setEnquiryStatus(input)).rejects.toThrow(
      ENQUIRY_NOT_FOUND_MESSAGE,
    );
    expect(changeEnquiryStatus).not.toHaveBeenCalled();
  });
});
