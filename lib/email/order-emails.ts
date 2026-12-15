import { format } from "date-fns";

import { formatTime, parseIsoDate } from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import type { OrderEmailDetails, OrderEmailKind } from "@/lib/db/schema";
import { formatOrderReference } from "@/lib/orders";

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

/**
 * The email telling a guest their pickup order was placed, or that the
 * restaurant cancelled it. Plain text, like the booking emails, and like
 * them without prices, an address or a phone number until real ones exist.
 *
 * @param siteUrl - the site's base URL, for the link to order again.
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
      lead,
      "",
      `Where:      ${place}`,
      `Pickup:     ${when}`,
      `Reference:  ${formatOrderReference(details.reference)}`,
      "",
      ...details.items.map(({ name, quantity }) => `${quantity} x ${name}`),
      "",
      kind === "order_confirmed"
        ? "Orders can't be changed or cancelled online. If your plans change, contact the restaurant with your reference."
        : `To order again, go to ${siteLink(siteUrl, "order")}`,
      "",
      "Hearthwick",
      "",
    ].join("\n"),
  };
}
