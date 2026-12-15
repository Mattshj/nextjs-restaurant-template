import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ENQUIRY_CHANGED_MESSAGE,
  EnquiryActionError,
} from "@/lib/enquiries/rules";

import { changeEnquiryStatusAction } from "./actions";

const setEnquiryStatus = vi.fn();
vi.mock("@/lib/enquiries", () => ({
  setEnquiryStatus: (input: unknown) => setEnquiryStatus(input),
}));
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));

const idle = { enquiryId: null, status: null, message: null };

function form() {
  const data = new FormData();
  data.set("enquiryId", "e-1");
  data.set("from", "new");
  data.set("to", "contacted");
  return data;
}

beforeEach(() => {
  setEnquiryStatus.mockReset().mockResolvedValue("contacted");
  refresh.mockReset();
});

describe("changeEnquiryStatusAction", () => {
  it("makes the change and refreshes the list", async () => {
    expect(await changeEnquiryStatusAction(idle, form())).toEqual({
      enquiryId: "e-1",
      status: "contacted",
      message: null,
    });
    expect(setEnquiryStatus).toHaveBeenCalledWith({
      enquiryId: "e-1",
      from: "new",
      to: "contacted",
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("says when someone else got there first, and shows the latest", async () => {
    setEnquiryStatus.mockRejectedValue(
      new EnquiryActionError(ENQUIRY_CHANGED_MESSAGE),
    );

    expect(await changeEnquiryStatusAction(idle, form())).toEqual({
      enquiryId: "e-1",
      status: null,
      message: ENQUIRY_CHANGED_MESSAGE,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("lets any other failure through, so its details stay on the server", async () => {
    setEnquiryStatus.mockRejectedValue(new Error("connection lost"));

    await expect(changeEnquiryStatusAction(idle, form())).rejects.toThrow(
      "connection lost",
    );
  });
});
