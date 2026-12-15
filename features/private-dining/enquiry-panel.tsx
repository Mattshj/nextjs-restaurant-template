import Link from "next/link";

import { PARTY_SIZE_MAX } from "@/lib/booking";
import { bookingHref } from "@/lib/data/site";

import { EnquiryForm } from "./enquiry-form";

const linkClass =
  "font-semibold text-cream underline underline-offset-4 whitespace-nowrap";

/** The enquiry form on a graphite panel: the target of every "Start an enquiry". */
export function EnquiryPanel() {
  return (
    <section
      id="enquiry"
      aria-labelledby="enquiry-title"
      className="page-container scroll-mt-6 pb-16 md:pb-22"
    >
      <div className="grid gap-10 rounded-banner surface-dark p-6 md:p-10 lg:grid-cols-[2fr_3fr] lg:gap-16 lg:p-14">
        {/* Keeps the intro beside the form, which is much taller. */}
        <div className="flex flex-col gap-5 lg:sticky lg:top-10 lg:self-start">
          <h2
            id="enquiry-title"
            className="font-heading text-section font-extrabold tracking-heading"
          >
            Plan your event
          </h2>
          <p className="text-lg leading-relaxed text-muted-on-graphite">
            The more you tell us, the closer our first proposal will be. You can
            change your mind about any of it.
          </p>
          <p className="leading-relaxed text-muted-on-graphite">
            {PARTY_SIZE_MAX} or fewer, and happy in the main room?{" "}
            <Link href={bookingHref} className={linkClass}>
              Book a table online
            </Link>
            .
          </p>
        </div>
        <EnquiryForm />
      </div>
    </section>
  );
}
