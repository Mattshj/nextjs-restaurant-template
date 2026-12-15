import {
  accountEmailKinds,
  bookingEmailKinds,
  orderEmailKinds,
  type AccountEmail,
  type BookingEmail,
  type EnquiryEmail,
  type OrderEmail,
} from "@/lib/db/schema";

import { renderAccountEmail } from "./account-emails";
import { renderBookingEmail } from "./booking-emails";
import { renderEnquiryEmail } from "./enquiry-emails";
import type { EmailContent } from "./mailer";
import { renderOrderEmail } from "./order-emails";

/** An email of any kind, as the outbox holds it. */
export type QueuedEmail =
  BookingEmail | AccountEmail | OrderEmail | EnquiryEmail;

/** Whether an email is about a booking. */
export function isBookingEmail(email: QueuedEmail): email is BookingEmail {
  return (bookingEmailKinds as readonly string[]).includes(email.kind);
}

/** Whether an email is about an account, so may carry a link with a token. */
export function isAccountEmail(email: QueuedEmail): email is AccountEmail {
  return (accountEmailKinds as readonly string[]).includes(email.kind);
}

/** Whether an email is about a pickup order. */
export function isOrderEmail(email: QueuedEmail): email is OrderEmail {
  return (orderEmailKinds as readonly string[]).includes(email.kind);
}

/** What an outbox email says, whichever kind it is. */
export function renderEmail(email: QueuedEmail, siteUrl: URL): EmailContent {
  if (isBookingEmail(email)) {
    return renderBookingEmail(email.kind, email.details, siteUrl);
  }
  if (isAccountEmail(email)) {
    return renderAccountEmail(email.kind, email.details, siteUrl);
  }
  if (isOrderEmail(email)) {
    return renderOrderEmail(email.kind, email.details, siteUrl);
  }
  return renderEnquiryEmail(email.details);
}
