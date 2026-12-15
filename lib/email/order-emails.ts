import { format } from "date-fns";

import { formatTime, parseIsoDate } from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import type { OrderEmailDetails, OrderEmailKind } from "@/lib/db/schema";
import { PICKUP_NOTICE_MINUTES, formatOrderReference } from "@/lib/orders";

import type { EmailContent } from "./mailer";
import { siteLink } from "./site-link";

const headlines: Record<OrderEmailKind, { subject: string; lead: string }> = {
  order_confirmed: {
    subject: "Order confirmed",
    lead: "We have your order. You pay when you collect it.",
  },
  order_cancelled: {
    subject: "Order cancelled",
    lead: "The restaurant has cancelled your pickup order, so there is nothing to collect or pay.",
  },
};

const CANCELLED_BY_GUEST =
  "You have cancelled your pickup order, so there is nothing to collect or pay.";

/**
 * The email telling a guest their pickup order was placed, or cancelled,
 * and whether they or the restaurant cancelled it. Plain text, like the booking emails, and like
 * them without prices, an address or a phone number until real ones exist.
 *
 * @param siteUrl - the site's base URL, for links to cancel or order again.
 */
export function renderOrderEmail(
  kind: OrderEmailKind,
  details: OrderEmailDetails,
  siteUrl: URL,
): EmailContent {
  const place = `Hearthwick ${
    locations.find((location) => location.id === details.locationId)?.name ??
    details.locationId
  }`;
  const day = parseIsoDate(details.date);
  const when = `${day ? format(day, "EEEE d MMMM yyyy") : details.date}, ${formatTime(details.time)}`;
  const { subject, lead } = headlines[kind];

  return {
    subject: `${subject}: ${place}, ${when}`,
    text: [
      `Hi ${details.guestName},`,
      "",
      details.cancelledBy === "guest" ? CANCELLED_BY_GUEST : lead,
      "",
      `Where:      ${place}`,
      `Pickup:     ${when}`,
      `Reference:  ${formatOrderReference(details.reference)}`,
      "",
      ...details.items.map(({ name, quantity }) => `${quantity} x ${name}`),
      "",
      kind === "order_confirmed"
        ? `To cancel, go to ${siteLink(siteUrl, "manage-order")} at least ${PICKUP_NOTICE_MINUTES} minutes before your pickup time, and enter your reference and this email address. To change your order, contact the restaurant.`
        : `To order again, go to ${siteLink(siteUrl, "order")}`,
      "",
      "Hearthwick",
      "",
    ].join("\n"),
  };
}
