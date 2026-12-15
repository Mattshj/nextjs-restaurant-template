"use server";

import { getClientKey } from "@/lib/client-key";
import { getDb } from "@/lib/db";
import { createEnquiry } from "@/lib/db/enquiries";
import {
  ENQUIRY_FAILED_MESSAGE,
  ENQUIRY_FIELDS,
  EventDateError,
  TOO_MANY_ENQUIRIES_MESSAGE,
  validateEnquiry,
  type EnquiryErrors,
  type EnquiryFields,
} from "@/lib/enquiries/rules";
import { getEnquiryRateLimiter } from "@/lib/services";
import type { Enquiry } from "@/lib/types";

/** What the confirmation repeats back to the guest. */
export type SentEnquiry = Pick<
  Enquiry,
  "name" | "email" | "locationId" | "date" | "partySize"
>;

/** What became of an enquiry, for the form to show. */
export type SendEnquiryResult =
  | {
      status: "error";
      /** What to fix, by field. */
      errors: EnquiryErrors;
      /** Why it couldn't be sent, when that isn't about one field. */
      message: string | null;
    }
  | { status: "sent"; enquiry: SentEnquiry };

/** Every field as text: `""` for anything missing, or that isn't text. */
function readFields(input: unknown): EnquiryFields {
  const given = Object(input) as Record<string, unknown>;
  return Object.fromEntries(
    ENQUIRY_FIELDS.map((name) => {
      const value = given[name];
      return [name, typeof value === "string" ? value : ""];
    }),
  ) as EnquiryFields;
}

/**
 * Sends a private dining enquiry. Anyone can post to this, so every field
 * is read as text and checked here, whatever the form did, and each client
 * may send only so many an hour. Unexpected failures are logged and answered
 * with a general message.
 *
 * @param input - the form as typed (`EnquiryFields`).
 */
export async function sendEnquiryAction(
  input: unknown,
): Promise<SendEnquiryResult> {
  const failed = (
    message: string | null,
    errors: EnquiryErrors = {},
  ): SendEnquiryResult => ({ status: "error", errors, message });

  // Check first: a form with mistakes doesn't count towards the limit.
  const checked = validateEnquiry(readFields(input));
  if (checked.errors) return failed(null, checked.errors);
  const { enquiry } = checked;

  try {
    if (!(await getEnquiryRateLimiter().consume(await getClientKey()))) {
      return failed(TOO_MANY_ENQUIRIES_MESSAGE);
    }
    await createEnquiry(getDb(), enquiry);
  } catch (error) {
    if (error instanceof EventDateError) {
      return failed(null, { date: error.message });
    }
    console.error("Couldn't save a private dining enquiry:", error);
    return failed(ENQUIRY_FAILED_MESSAGE);
  }

  const { name, email, locationId, date, partySize } = enquiry;
  return {
    status: "sent",
    enquiry: { name, email, locationId, date, partySize },
  };
}
