import { format } from "date-fns";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatPartySize, parseIsoDate } from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import type { EnquiryPage } from "@/lib/enquiries";
import {
  ENQUIRY_STATUS_LABELS,
  ENQUIRY_STATUSES,
  enquiriesHref,
} from "@/lib/enquiries/rules";
import type { StaffEnquiry } from "@/lib/types";
import { cn } from "@/lib/utils";

import { enquiryHeadingId } from "./heading-id";
import { StatusButtons, StatusChanges } from "./status-controls";

/** When something happened, at the enquiry's location, e.g. "4 Dec 2026, 7:05 pm". */
function formatWhen(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(at));
}

/** Links choosing which enquiries are listed, each with how many there are. */
export function EnquiryFilter({
  status,
  counts,
}: Pick<EnquiryPage, "status" | "counts">) {
  const total = ENQUIRY_STATUSES.reduce((sum, key) => sum + counts[key], 0);
  const choices = [
    { key: null, label: "All", count: total },
    ...ENQUIRY_STATUSES.map((key) => ({
      key,
      label: ENQUIRY_STATUS_LABELS[key].label,
      count: counts[key],
    })),
  ];

  return (
    <nav aria-label="Filter by status">
      <ul className="flex flex-wrap gap-2">
        {choices.map(({ key, label, count }) => {
          const current = key === status;
          return (
            <li key={label}>
              <Link
                href={enquiriesHref({ status: key })}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "inline-flex h-11 items-center gap-1 rounded-full border px-5 font-semibold transition-colors",
                  current
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-current hover:bg-current/10",
                )}
              >
                {label} <span className="tabular-nums">({count})</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** One of an enquiry's facts; a `wide` one gets a row to itself on a phone. */
function Fact({
  term,
  wide = false,
  children,
}: {
  term: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1",
        wide && "col-span-2 sm:col-span-1",
      )}
    >
      <dt className="text-sm font-semibold text-muted-foreground">{term}</dt>
      <dd className="font-semibold break-words">{children}</dd>
    </div>
  );
}

/** One enquiry: what the guest asked for, how to reply, and where it stands. */
function EnquiryCard({ enquiry }: { enquiry: StaffEnquiry }) {
  const headingId = enquiryHeadingId(enquiry.id);
  const day = parseIsoDate(enquiry.date);
  const when = (at: string) => (
    <time dateTime={at}>{formatWhen(at, enquiry.timeZone)}</time>
  );

  return (
    <article
      aria-labelledby={headingId}
      className="flex flex-col gap-6 rounded-card bg-card p-5 md:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h3
            id={headingId}
            tabIndex={-1}
            className="font-heading text-2xl font-bold tracking-heading break-words"
          >
            {enquiry.name}
          </h3>
          <p className="text-sm text-muted-foreground">
            Sent {when(enquiry.sentAt)}
          </p>
        </div>
        <Badge
          variant={enquiry.status === "new" ? "primary" : "subtle"}
          size="sm"
        >
          {ENQUIRY_STATUS_LABELS[enquiry.status].label}
        </Badge>
      </div>

      <dl className="grid grid-cols-2 gap-x-8 gap-y-4 lg:grid-cols-4">
        <Fact term="Date">
          {day ? format(day, "EEE d MMM yyyy") : enquiry.date}
        </Fact>
        <Fact term="Location">
          {locations.find((location) => location.id === enquiry.locationId)
            ?.name ?? enquiry.locationId}
        </Fact>
        <Fact term="Group">{formatPartySize(enquiry.partySize)}</Fact>
        <Fact term="Phone">
          {enquiry.phone ? (
            <a
              href={`tel:${enquiry.phone.replace(/[^\d+]/g, "")}`}
              className="underline underline-offset-2"
            >
              {enquiry.phone}
            </a>
          ) : (
            <span className="font-normal text-muted-foreground">Not given</span>
          )}
        </Fact>
        <Fact term="Budget" wide>
          {enquiry.budget ?? (
            <span className="font-normal text-muted-foreground">Not given</span>
          )}
        </Fact>
        <Fact term="Email" wide>
          <a
            href={`mailto:${enquiry.email}`}
            className="wrap-anywhere underline underline-offset-2"
          >
            {enquiry.email}
          </a>
        </Fact>
        {enquiry.occasion && (
          <Fact term="Occasion" wide>
            {enquiry.occasion}
          </Fact>
        )}
      </dl>

      {enquiry.message && (
        <div className="flex max-w-3xl flex-col gap-1">
          <h4 className="text-sm font-semibold text-muted-foreground">
            Message
          </h4>
          <p className="leading-relaxed break-words whitespace-pre-line">
            {enquiry.message}
          </p>
        </div>
      )}

      <div className="flex flex-col gap-4 border-t border-border pt-5 lg:flex-row lg:items-end lg:justify-between">
        {enquiry.changes.length > 0 ? (
          <ol
            aria-label="History"
            className="flex flex-col gap-1 text-sm text-muted-foreground"
          >
            {enquiry.changes.map((change) => (
              <li key={change.id}>
                Marked {ENQUIRY_STATUS_LABELS[change.to].label.toLowerCase()} by{" "}
                {change.by ?? "a former member of staff"}, {when(change.at)}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">No changes yet.</p>
        )}
        <StatusButtons enquiry={enquiry} />
      </div>
    </article>
  );
}

/** Why a list is empty. */
function emptyMessage({
  status,
  paged,
}: Pick<EnquiryPage, "status" | "paged">): string {
  if (paged) return "No more enquiries.";
  if (status) {
    return `No ${ENQUIRY_STATUS_LABELS[status].label.toLowerCase()} enquiries.`;
  }
  return "No enquiries yet. They appear here when a guest sends one from the private dining page.";
}

/**
 * A page of private dining enquiries for staff, new ones first, each with
 * its status, who changed it and buttons to move it on.
 */
export function EnquiryList({ page }: { page: EnquiryPage }) {
  const { status, enquiries, paged, next } = page;
  const title = status
    ? `${ENQUIRY_STATUS_LABELS[status].label} enquiries`
    : "All enquiries";

  return (
    <section aria-labelledby="enquiries-title" className="flex flex-col gap-6">
      <h2
        id="enquiries-title"
        className="font-heading text-2xl font-extrabold tracking-heading"
      >
        {title}
      </h2>
      <StatusChanges>
        {enquiries.length === 0 ? (
          <p className="rounded-card bg-card p-6 text-muted-foreground">
            {emptyMessage(page)}
          </p>
        ) : (
          <ul className="flex flex-col gap-5">
            {enquiries.map((enquiry) => (
              <li key={enquiry.id}>
                <EnquiryCard enquiry={enquiry} />
              </li>
            ))}
          </ul>
        )}
      </StatusChanges>
      {(paged || next) && (
        <nav aria-label="Pages" className="flex flex-wrap gap-3">
          {paged && (
            <Button asChild variant="outline">
              <Link href={enquiriesHref({ status })}>First page</Link>
            </Button>
          )}
          {next && (
            <Button asChild variant="outline">
              <Link href={enquiriesHref({ status, cursor: next })}>
                Next page
              </Link>
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}
