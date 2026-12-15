import "server-only";

import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  changeEnquiryStatus,
  countEnquiries,
  listEnquiries,
} from "@/lib/db/enquiries";
import type { EnquiryStatus, StaffEnquiry } from "@/lib/types";

import {
  ENQUIRY_NOT_FOUND_MESSAGE,
  EnquiryActionError,
  formatEnquiryCursor,
  parseEnquiryCursor,
  parseEnquiryId,
  parseEnquiryStatus,
} from "./rules";

/*
 * The staff data access layer for private dining enquiries. Each function
 * checks the session itself before it reads or changes anything, whoever
 * calls it, and takes untrusted input: it comes from the page's URL or a
 * form. Guests send enquiries through features/private-dining/actions.ts.
 */

/** A page of enquiries, as the staff page shows it. */
export type EnquiryPage = {
  /** The status the list is limited to, or `null` for all. */
  status: EnquiryStatus | null;
  /** How many enquiries there are with each status. */
  counts: Record<EnquiryStatus, number>;
  enquiries: StaffEnquiry[];
  /** Whether this page started from a cursor (isn't the first). */
  paged: boolean;
  /** The next page's `?cursor=`, or `null` on the last page. */
  next: string | null;
};

/**
 * A page of enquiries, new ones first.
 *
 * @param params - the page's `?status=` and `?cursor=`. A status or cursor
 *   that isn't one means every status, or the first page.
 */
export async function getEnquiries(params: {
  status?: unknown;
  cursor?: unknown;
}): Promise<EnquiryPage> {
  await requireStaff();
  const db = getDb();
  const status = parseEnquiryStatus(params.status);
  const after = parseEnquiryCursor(params.cursor);
  const [counts, { enquiries, next }] = await Promise.all([
    countEnquiries(db),
    listEnquiries(db, { status, after }),
  ]);
  return {
    status,
    counts,
    enquiries,
    paged: after !== null,
    next: next ? formatEnquiryCursor(next) : null,
  };
}

/**
 * Moves an enquiry to another status, as the signed-in staff member.
 *
 * @param input - `from` is the status they saw it with.
 * @returns the new status.
 * @throws {EnquiryActionError} if it has changed since, or the input isn't
 *   a change to an enquiry.
 */
export async function setEnquiryStatus(input: {
  enquiryId: unknown;
  from: unknown;
  to: unknown;
}): Promise<EnquiryStatus> {
  const member = await requireStaff();
  const enquiryId = parseEnquiryId(input.enquiryId);
  const from = parseEnquiryStatus(input.from);
  const to = parseEnquiryStatus(input.to);
  if (!enquiryId || !from || !to || from === to) {
    throw new EnquiryActionError(ENQUIRY_NOT_FOUND_MESSAGE);
  }
  await changeEnquiryStatus(getDb(), {
    enquiryId,
    from,
    to,
    staffId: member.id,
  });
  return to;
}
