import { SectionHeader } from "@/components/section-header";
import { PRIVATE_DINING_PATH } from "@/lib/enquiries/rules";

import { UrlBookingForm } from "./url-booking-form";

/**
 * "Reserve your table" panel, the target of every "Book a table" link.
 *
 * The form is prerendered with the default location, so the HTML already
 * looks finished; `?location=` is applied once the page hydrates, without
 * remounting the form (see {@link UrlBookingForm}).
 */
export function BookingPanel() {
  return (
    <section
      id="book"
      aria-labelledby="book-title"
      className="page-container scroll-mt-6 pb-16 md:pb-22"
    >
      <div className="flex flex-col gap-6 rounded-banner surface-dark p-6 md:p-8">
        <SectionHeader
          id="book-title"
          title="Reserve your table"
          size="panel"
          action={{
            label: "Larger group? Plan an event",
            href: PRIVATE_DINING_PATH,
          }}
        />
        <UrlBookingForm />
      </div>
    </section>
  );
}
