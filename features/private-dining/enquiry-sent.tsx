"use client";

import { format } from "date-fns";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { formatPartySize, parseIsoDate } from "@/lib/booking";
import { locations } from "@/lib/data/locations";

import type { SentEnquiry } from "./actions";

type EnquirySentProps = {
  enquiry: SentEnquiry;
  onSendAnother: () => void;
};

/**
 * Confirms an enquiry was sent: what it was for, who replies and that
 * nothing is booked yet. It replaces the form, so focus moves to its
 * heading; keyboard and screen reader users would otherwise be left on a
 * button that no longer exists.
 */
export function EnquirySent({ enquiry, onSendAnother }: EnquirySentProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const day = parseIsoDate(enquiry.date);
  const details = [
    [
      "Location",
      locations.find((location) => location.id === enquiry.locationId)?.name,
    ],
    ["Date", day ? format(day, "EEEE d MMMM yyyy") : enquiry.date],
    ["Group", formatPartySize(enquiry.partySize)],
  ] as const;

  return (
    <section aria-labelledby="enquiry-sent" className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h3
          id="enquiry-sent"
          ref={headingRef}
          tabIndex={-1}
          className="scroll-mt-8 font-heading text-2xl font-extrabold tracking-heading break-words"
        >
          Thank you, {enquiry.name}. We have your enquiry.
        </h3>
        <p className="leading-relaxed text-muted-on-graphite">
          Someone from the restaurant will read it and reply to{" "}
          <strong className="font-semibold wrap-anywhere text-cream">
            {enquiry.email}
          </strong>
          . This isn&rsquo;t a booking yet: nothing is reserved until
          you&rsquo;ve agreed the details with us.
        </p>
      </div>

      <dl className="grid gap-4 border-y border-graphite-border py-6 sm:grid-cols-3">
        {details.map(([term, value]) => (
          <div key={term} className="flex flex-col gap-1">
            <dt className="text-sm font-semibold text-muted-on-graphite">
              {term}
            </dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <Button
        type="button"
        variant="outline"
        onClick={onSendAnother}
        className="w-full sm:w-auto sm:self-start"
      >
        Send another enquiry
      </Button>
    </section>
  );
}
