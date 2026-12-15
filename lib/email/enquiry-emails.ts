import { format } from "date-fns";

import { formatPartySize, parseIsoDate } from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import type { EnquiryEmailDetails } from "@/lib/db/schema";

import type { EmailContent } from "./mailer";

/**
 * The email acknowledging a private dining enquiry. Plain text, like the
 * booking emails. It says only what is true: a person will read the
 * enquiry and reply, and nothing is booked yet. No promise of when.
 */
export function renderEnquiryEmail(details: EnquiryEmailDetails): EmailContent {
  const place = `Hearthwick ${
    locations.find((location) => location.id === details.locationId)?.name ??
    details.locationId
  }`;
  const day = parseIsoDate(details.date);

  return {
    subject: `We have your private dining enquiry: ${place}`,
    text: [
      `Hi ${details.name},`,
      "",
      "Thank you for asking about private dining. We have your enquiry, and someone from the restaurant will read it and reply to this address.",
      "",
      `Where:  ${place}`,
      `When:   ${day ? format(day, "EEEE d MMMM yyyy") : details.date}`,
      `Group:  ${formatPartySize(details.partySize)}`,
      "",
      "This isn't a booking: nothing is reserved until you've agreed the details with us.",
      "",
      "If you didn't send an enquiry, you can ignore this email.",
      "",
      "Hearthwick",
      "",
    ].join("\n"),
  };
}
