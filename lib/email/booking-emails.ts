import { format } from "date-fns";

import {
  formatPartySize,
  formatReference,
  formatTime,
  parseIsoDate,
} from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import type { BookingEmailDetails, emailKind } from "@/lib/db/schema";

import type { EmailMessage } from "./mailer";

/** Why a guest is emailed about their booking. */
export type BookingEmailKind = (typeof emailKind.enumValues)[number];

const headlines: Record<BookingEmailKind, { subject: string; lead: string }> = {
  booking_confirmed: { subject: "Booked", lead: "Your table is booked." },
  booking_changed: {
    subject: "Changed",
    lead: "Your booking has been changed. Here are the new details.",
  },
  booking_cancelled: {
    subject: "Cancelled",
    lead: "Your booking has been cancelled. Nothing more to do.",
  },
};

/**
 * The email telling a guest their booking was confirmed, changed or
 * cancelled. Plain text: it reads the same in every mail client and has
 * nothing to render wrongly. Only what the guest gave and the booking
 * itself go in; no address or phone number until real ones exist.
 *
 * @param siteUrl - the site's base URL, for the manage-booking link.
 */
export function renderBookingEmail(
  kind: BookingEmailKind,
  details: BookingEmailDetails,
  siteUrl: URL,
): Omit<EmailMessage, "to" | "idempotencyKey"> {
  const place = `Hearthwick ${
    locations.find((location) => location.id === details.locationId)?.name ??
    details.locationId
  }`;
  const day = parseIsoDate(details.date);
  const when = `${day ? format(day, "EEEE d MMMM yyyy") : details.date}, ${formatTime(details.time)}`;
  const { subject, lead } = headlines[kind];
  // Resolve against the site's folder, so a site in a sub-path keeps it.
  const base = siteUrl.href.endsWith("/") ? siteUrl.href : `${siteUrl.href}/`;
  const link = (path: string) => new URL(path, base).href;

  const next =
    kind === "booking_cancelled"
      ? `To book again, go to ${link(".")}`
      : `To change or cancel, go to ${link("manage-booking")} and enter your reference and this email address.`;

  return {
    subject: `${subject}: ${place}, ${when}`,
    text: [
      `Hi ${details.guestName},`,
      "",
      lead,
      "",
      `Where:      ${place}`,
      `When:       ${when}`,
      `Party:      ${formatPartySize(details.partySize)}`,
      `Reference:  ${formatReference(details.reference)}`,
      "",
      next,
      "",
      "Hearthwick",
      "",
    ].join("\n"),
  };
}
