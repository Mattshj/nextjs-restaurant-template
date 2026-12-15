"use server";

import { refresh } from "next/cache";

import { setEnquiryStatus } from "@/lib/enquiries";
import { EnquiryActionError } from "@/lib/enquiries/rules";
import type { EnquiryStatus } from "@/lib/types";

/** What the enquiries page shows after a status change. */
export type EnquiryStatusState = {
  /** The enquiry last acted on, `null` before any. */
  enquiryId: string | null;
  /** Its new status, or `null` if the change couldn't be made. */
  status: EnquiryStatus | null;
  /** Why it couldn't be made. */
  message: string | null;
};

/**
 * Moves the enquiry in `enquiryId` from the status in `from` to the one in
 * `to`, then refreshes the list, also when someone else got there first.
 */
export async function changeEnquiryStatusAction(
  _previous: EnquiryStatusState,
  formData: FormData,
): Promise<EnquiryStatusState> {
  const enquiryId = String(formData.get("enquiryId"));
  try {
    const status = await setEnquiryStatus({
      enquiryId,
      from: formData.get("from"),
      to: formData.get("to"),
    });
    refresh();
    return { enquiryId, status, message: null };
  } catch (error) {
    if (!(error instanceof EnquiryActionError)) throw error;
    refresh();
    return { enquiryId, status: null, message: error.message };
  }
}
