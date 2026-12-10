import { format } from "date-fns";

import { Badge } from "@/components/ui/badge";
import {
  formatPartySize,
  formatReference,
  formatTime,
  parseIsoDate,
} from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import type {
  BookingSlot,
  GuestProfile as GuestProfileData,
  GuestProfileBooking,
  LocationId,
  StaffTimelineEvent,
} from "@/lib/types";

import { GuestNotes, GuestTags, TagBadges } from "./guest-notes";

function locationName(id: LocationId): string {
  return locations.find((location) => location.id === id)?.name ?? id;
}

/** A `YYYY-MM-DD` day, e.g. "Fri 4 Dec 2026". */
function formatDay(date: string): string {
  const day = parseIsoDate(date);
  return day ? format(day, "EEE d MMM yyyy") : date;
}

/** A slot in a history line, e.g. "Fri 4 Dec, 7:00 pm". */
function describeSlot({ date, time }: BookingSlot): string {
  const day = parseIsoDate(date);
  return `${day ? format(day, "EEE d MMM") : date}, ${formatTime(time)}`;
}

/** Who did it, for staff: a member of staff by name, or the guest. */
function byWhom(event: StaffTimelineEvent): string {
  if (event.by === "guest") return "by the guest";
  return event.staffName ? `by ${event.staffName}` : "by staff";
}

/**
 * One event in plain words for staff, naming who acted, e.g. "Booked by
 * the guest", "Moved from Fri 4 Dec, 7:00 pm to Sat 5 Dec, 8:00 pm
 * (party of 4) by Sam Host" or "Marked as a no-show by staff" (once the
 * member's account is gone).
 */
export function describeStaffEvent(event: StaffTimelineEvent): string {
  const who = byWhom(event);
  switch (event.kind) {
    case "confirmed":
      return `Booked ${who}`;
    case "changed": {
      const { from, to } = event;
      const moved = from.date !== to.date || from.time !== to.time;
      if (!moved) {
        return `Changed from ${formatPartySize(from.partySize)} to ${formatPartySize(to.partySize)} ${who}`;
      }
      const party =
        from.partySize !== to.partySize ? ` (party of ${to.partySize})` : "";
      return `Moved from ${describeSlot(from)} to ${describeSlot(to)}${party} ${who}`;
    }
    case "cancelled":
      return `Cancelled ${who}`;
    case "walk_in":
      return `Seated as a walk-in ${who}`;
    case "seated":
      return `Seated ${who}`;
    case "no_show":
      return `Marked as a no-show ${who}`;
    case "arrival_undone":
      return `${event.undid === "seated" ? "Seated" : "No-show"} mark undone ${who}`;
  }
}

/** When an event happened, at the booking's location, e.g. "4 Dec, 7:05 pm". */
function formatEventTime(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(at));
}

/**
 * A guest's profile for staff: their contact details and tags, counts
 * over every booking made with their email, staff notes, and their latest
 * bookings, each with a history that names the staff member who acted. Rendered on the server
 * only: nothing here reaches a guest.
 */
export function GuestProfile({ profile }: { profile: GuestProfileData }) {
  const { stats } = profile;
  const listed = profile.bookings.length;

  return (
    <div className="flex flex-col gap-10">
      <section
        aria-labelledby="guest-name"
        className="flex flex-col gap-4 rounded-banner surface-dark p-6 md:p-8"
      >
        <div className="flex flex-wrap items-center gap-3">
          <h2
            id="guest-name"
            className="font-heading text-3xl font-extrabold tracking-heading md:text-4xl"
          >
            {profile.name || profile.email}
          </h2>
          {profile.hasAccount && (
            <Badge variant="primary" size="sm">
              Has an account
            </Badge>
          )}
        </div>
        <TagBadges tags={profile.tags} />
        <dl className="grid gap-x-8 gap-y-2 sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-on-graphite">Email</dt>
          <dd>
            <a
              href={`mailto:${profile.email}`}
              className="break-all underline underline-offset-2"
            >
              {profile.email}
            </a>
          </dd>
          <dt className="text-muted-on-graphite">Phone</dt>
          <dd>
            {profile.phone ? (
              <a
                href={`tel:${profile.phone.replace(/[^\d+]/g, "")}`}
                className="underline underline-offset-2"
              >
                {profile.phone}
              </a>
            ) : (
              "None given"
            )}
          </dd>
          <dt className="text-muted-on-graphite">Guest since</dt>
          <dd>{format(new Date(profile.since), "MMMM yyyy")}</dd>
        </dl>
      </section>

      <section aria-labelledby="guest-numbers" className="flex flex-col gap-4">
        <h2
          id="guest-numbers"
          className="font-heading text-2xl font-bold tracking-heading"
        >
          At a glance
        </h2>
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Stat term="Visits" value={String(stats.visits)} />
          <Stat term="No-shows" value={String(stats.noShows)} />
          <Stat term="Cancellations" value={String(stats.cancellations)} />
          <Stat term="Upcoming" value={String(stats.upcoming)} />
          <Stat
            term="Usual party"
            value={
              stats.averagePartySize === null
                ? "None yet"
                : String(stats.averagePartySize)
            }
          />
          <Stat
            term="Favourite location"
            value={
              stats.favouriteLocation
                ? locationName(stats.favouriteLocation)
                : "None yet"
            }
          />
          <Stat
            term="First visit"
            value={stats.firstVisit ? formatDay(stats.firstVisit) : "None yet"}
          />
          <Stat
            term="Last visit"
            value={stats.lastVisit ? formatDay(stats.lastVisit) : "None yet"}
          />
        </dl>
      </section>

      <section aria-labelledby="guest-notes" className="flex flex-col gap-6">
        <h2
          id="guest-notes"
          className="font-heading text-2xl font-bold tracking-heading"
        >
          Tags and notes
        </h2>
        <GuestTags profileId={profile.id} tags={profile.tags} />
        <GuestNotes profileId={profile.id} notes={profile.notes} />
      </section>

      <section aria-labelledby="guest-bookings" className="flex flex-col gap-4">
        <h2
          id="guest-bookings"
          className="font-heading text-2xl font-bold tracking-heading"
        >
          Bookings
        </h2>
        <p className="text-muted-foreground">
          {stats.bookings === listed
            ? `${stats.bookings} ${stats.bookings === 1 ? "booking" : "bookings"}, newest first.`
            : `The latest ${listed} of ${stats.bookings} bookings, newest first.`}
        </p>
        {listed === 0 ? (
          <p>No bookings.</p>
        ) : (
          <ol className="flex flex-col gap-4">
            {profile.bookings.map((booking) => (
              <li key={booking.id}>
                <BookingRecord
                  booking={booking}
                  showName={booking.guestName !== profile.name}
                />
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Stat({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex flex-col justify-between gap-2 rounded-card bg-card p-5">
      <dt className="text-sm font-semibold text-muted-foreground">{term}</dt>
      <dd className="font-heading text-2xl font-bold tracking-heading break-words">
        {value}
      </dd>
    </div>
  );
}

function BookingRecord({
  booking,
  showName,
}: {
  booking: GuestProfileBooking;
  /** Whether it was booked under another name than the profile's. */
  showName: boolean;
}) {
  const reference = formatReference(booking.reference);
  return (
    <article
      aria-labelledby={`booking-${booking.id}`}
      className="flex flex-col gap-3 rounded-card bg-card p-5 md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          id={`booking-${booking.id}`}
          className="font-heading text-lg font-bold tracking-heading"
        >
          {formatDay(booking.date)}, {formatTime(booking.time)} ·{" "}
          {locationName(booking.locationId)}
        </h3>
        <StatusBadge booking={booking} />
      </div>
      <p className="text-muted-foreground">
        {formatPartySize(booking.partySize)} · {reference}
        {showName && <> · booked as {booking.guestName}</>}
      </p>
      {booking.notes && (
        <p>
          <span className="font-semibold">Requests:</span> {booking.notes}
        </p>
      )}
      <details>
        <summary className="w-fit cursor-pointer rounded-md text-sm font-semibold underline underline-offset-4">
          History of {reference}
        </summary>
        {booking.timeline.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No history.</p>
        ) : (
          <ol className="mt-3 flex flex-col gap-2 text-sm">
            {booking.timeline.map((event, index) => (
              <li
                key={`${event.at}-${index}`}
                className="flex flex-wrap gap-x-2"
              >
                <span className="font-semibold">
                  {describeStaffEvent(event)}
                </span>
                <span aria-hidden="true" className="text-muted-foreground">
                  ·
                </span>
                <time dateTime={event.at} className="text-muted-foreground">
                  {formatEventTime(event.at, booking.timeZone)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </details>
    </article>
  );
}

function StatusBadge({ booking }: { booking: GuestProfileBooking }) {
  if (booking.status === "cancelled") {
    return (
      <Badge variant="secondary" size="sm">
        Cancelled
      </Badge>
    );
  }
  if (booking.arrival === "no_show") {
    return (
      <Badge variant="secondary" size="sm">
        No-show
      </Badge>
    );
  }
  if (booking.arrival === "seated") {
    return (
      <Badge variant="primary" size="sm">
        Seated
      </Badge>
    );
  }
  return (
    <Badge variant="subtle" size="sm">
      Confirmed
    </Badge>
  );
}
