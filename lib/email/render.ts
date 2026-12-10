import {
  bookingEmailKinds,
  type AccountEmail,
  type BookingEmail,
} from "@/lib/db/schema";

import { renderAccountEmail } from "./account-emails";
import { renderBookingEmail } from "./booking-emails";
import type { EmailContent } from "./mailer";

/** Whether an email is about a booking, rather than an account. */
export function isBookingEmail(
  email: BookingEmail | AccountEmail,
): email is BookingEmail {
  return (bookingEmailKinds as readonly string[]).includes(email.kind);
}

/** What an outbox email says, whichever kind it is. */
export function renderEmail(
  email: BookingEmail | AccountEmail,
  siteUrl: URL,
): EmailContent {
  return isBookingEmail(email)
    ? renderBookingEmail(email.kind, email.details, siteUrl)
    : renderAccountEmail(email.kind, email.details, siteUrl);
}
