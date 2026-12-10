"use client";

import { format } from "date-fns";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AddToCalendar } from "@/features/booking/add-to-calendar";
import {
  BOOKING_CANCELLED_NOTICE,
  BOOKING_CHANGED_NOTICE,
} from "@/features/manage-booking/manage-booking";
import {
  formatPartySize,
  formatReference,
  formatTime,
  orderAccountBookings,
  relativeDay,
} from "@/lib/booking";
import { bookingHref } from "@/lib/data/site";
import type {
  AccountBookingService,
  GuestStats,
  ManagedBooking,
} from "@/lib/types";

import { accountBookingService } from "./account-service";
import { BookingCard, bookingDay, locationName } from "./booking-card";

/** The account's booking tabs, in order; the first is the default. */
export const ACCOUNT_TABS = ["upcoming", "past", "cancelled"] as const;
export type AccountTab = (typeof ACCOUNT_TABS)[number];

const TAB_LABELS: Record<AccountTab, string> = {
  upcoming: "Upcoming",
  past: "Past",
  cancelled: "Cancelled",
};

const EMPTY_TAB: Record<AccountTab, string> = {
  upcoming: "Nothing coming up.",
  past: "No past bookings yet.",
  cancelled: "No cancelled bookings.",
};

/** A `?tab=` value, or `null` if it isn't one of {@link ACCOUNT_TABS}. */
export function parseAccountTab(value: string | null): AccountTab | null {
  return ACCOUNT_TABS.find((tab) => tab === value) ?? null;
}

/** Which tab a booking is listed under. */
function tabOf(booking: ManagedBooking): AccountTab {
  if (booking.status === "cancelled") return "cancelled";
  return booking.canChange ? "upcoming" : "past";
}

type AccountDashboardProps = {
  /** The guest's bookings, from the server. */
  bookings: ManagedBooking[];
  /** The guest's verified email, which their bookings were made with. */
  email: string;
  /** Counts from the server, read again after every change. */
  stats: GuestStats;
  /** When the guest's account was made. */
  memberSince: Date;
  /** Change, cancel and history: Server Actions by default; tests inject their own. */
  service?: AccountBookingService;
  /** Clock for "tomorrow" and "in 3 days". Tests inject one. */
  now?: () => Date;
};

type Open = { reference: string; mode: "change" | "cancel" };
type Notice = { reference: string; message: string };
type Focus = { reference: string; request: number };

/**
 * A signed-in guest's account: their next booking and a few numbers at a
 * glance, then every booking under Upcoming, Past and Cancelled tabs.
 *
 * The tab lives in `?tab=`. Reading the URL needs `<Suspense>`, but only
 * {@link TabFromUrl} sits inside it, so the tabs and their bookings are
 * rendered once and never swapped for a fallback (see `UrlBookingForm`).
 *
 * Upcoming bookings can be changed or cancelled with the manage-booking
 * page's forms; the next booking's buttons open them on its card in the
 * Upcoming tab. After a change, the booking moves to its new place (a
 * cancelled one to the Cancelled tab) and focus follows it.
 */
export function AccountDashboard({
  bookings: initial,
  email,
  stats,
  memberSince,
  service = accountBookingService,
  now = () => new Date(),
}: AccountDashboardProps) {
  const [bookings, setBookings] = useState(initial);
  const [tab, setTab] = useState<AccountTab>("upcoming");
  const [open, setOpen] = useState<Open | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Only set by the dashboard, and cleared when the guest picks a tab, so
  // a card remounted by switching tabs never takes focus by itself.
  const [focus, setFocus] = useState<Focus | null>(null);

  const ordered = orderAccountBookings(bookings);
  const next = ordered.find((booking) => booking.canChange) ?? null;
  const byTab = Object.fromEntries(
    ACCOUNT_TABS.map((name) => [
      name,
      ordered.filter((booking) => tabOf(booking) === name),
    ]),
  ) as Record<AccountTab, ManagedBooking[]>;

  function showTab(name: AccountTab) {
    setTab(name);
    const params = new URLSearchParams(window.location.search);
    if (name === ACCOUNT_TABS[0]) params.delete("tab");
    else params.set("tab", name);
    const query = params.toString();
    // Next.js syncs native history updates with useSearchParams, so this
    // re-renders without a server round trip.
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
    );
  }

  function focusOn(reference: string) {
    setFocus((last) => ({ reference, request: (last?.request ?? 0) + 1 }));
  }

  function update(updated: ManagedBooking, message: string) {
    setBookings((list) =>
      list.map((booking) =>
        booking.reference === updated.reference ? updated : booking,
      ),
    );
    setOpen(null);
    setNotice({ reference: updated.reference, message });
    showTab(tabOf(updated));
    focusOn(updated.reference);
  }

  /** From the next booking's buttons: the form opens on its own card. */
  function openOnCard(reference: string, mode: Open["mode"]) {
    showTab("upcoming");
    setNotice(null);
    setOpen({ reference, mode });
    // The cancel question takes focus itself; the change form doesn't.
    if (mode === "change") focusOn(reference);
  }

  function card(booking: ManagedBooking) {
    const mode =
      open?.reference === booking.reference ? open.mode : ("view" as const);
    return (
      <li key={booking.reference}>
        <BookingCard
          booking={booking}
          email={email}
          mode={mode}
          notice={
            notice?.reference === booking.reference ? notice.message : null
          }
          focusRequest={
            focus?.reference === booking.reference ? focus.request : 0
          }
          service={service}
          onOpen={(nextMode) => {
            setNotice(null);
            setOpen({ reference: booking.reference, mode: nextMode });
          }}
          onClose={() => setOpen(null)}
          onChanged={(changed) => update(changed, BOOKING_CHANGED_NOTICE)}
          onCancelled={(cancelled) =>
            update(cancelled, BOOKING_CANCELLED_NOTICE)
          }
        />
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <Suspense fallback={null}>
        <TabFromUrl onTab={setTab} />
      </Suspense>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <NextBooking
          booking={next}
          hasBookings={bookings.length > 0}
          email={email}
          now={now}
          onOpen={openOnCard}
        />
        <AccountStats stats={stats} memberSince={memberSince} />
      </div>

      <section aria-labelledby="your-bookings" className="flex flex-col gap-4">
        <h2
          id="your-bookings"
          className="font-heading text-2xl font-bold tracking-heading"
        >
          Your bookings
        </h2>
        <Tabs
          value={tab}
          onValueChange={(value) => {
            setOpen(null);
            setFocus(null);
            showTab(parseAccountTab(value) ?? ACCOUNT_TABS[0]);
          }}
        >
          <TabsList aria-label="Your bookings">
            {ACCOUNT_TABS.map((name) => (
              <TabsTrigger key={name} value={name}>
                {TAB_LABELS[name]}{" "}
                <span className="min-w-6 rounded-full bg-current/10 px-1.5 text-xs tabular-nums">
                  {byTab[name].length}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
          {ACCOUNT_TABS.map((name) => (
            <TabsContent key={name} value={name}>
              {byTab[name].length > 0 ? (
                <ul className="flex flex-col gap-4">{byTab[name].map(card)}</ul>
              ) : (
                <p className="text-muted-foreground">{EMPTY_TAB[name]}</p>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </section>
    </div>
  );
}

/**
 * Reports the URL's `?tab=` (or the default) whenever it changes, e.g. on
 * hydration or after a link to `/account?tab=cancelled`. Renders nothing.
 */
function TabFromUrl({ onTab }: { onTab: (tab: AccountTab) => void }) {
  const tab = parseAccountTab(useSearchParams().get("tab")) ?? ACCOUNT_TABS[0];

  useEffect(() => {
    onTab(tab);
  }, [tab, onTab]);

  return null;
}

/**
 * The guest's soonest upcoming booking, with how far off it is and quick
 * actions; or, with nothing coming up, a way to book.
 */
function NextBooking({
  booking,
  hasBookings,
  email,
  now,
  onOpen,
}: {
  booking: ManagedBooking | null;
  hasBookings: boolean;
  email: string;
  now: () => Date;
  onOpen: (reference: string, mode: Open["mode"]) => void;
}) {
  return (
    <section
      aria-labelledby="next-booking"
      className="flex flex-col gap-5 rounded-card surface-dark p-6 md:p-8"
    >
      <h2
        id="next-booking"
        className="text-sm font-semibold text-muted-on-graphite"
      >
        Next booking
      </h2>
      {booking ? (
        <NextBookingDetails booking={booking} now={now} onOpen={onOpen} />
      ) : (
        <>
          <p className="text-lg">
            {hasBookings ? (
              "Nothing booked for now."
            ) : (
              <>
                No bookings made with{" "}
                <strong className="font-semibold">{email}</strong> yet.
              </>
            )}
          </p>
          <div>
            <Button asChild size="lg" className="font-bold">
              <Link href={bookingHref}>Book a table</Link>
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function NextBookingDetails({
  booking,
  now,
  onOpen,
}: {
  booking: ManagedBooking;
  now: () => Date;
  onOpen: (reference: string, mode: Open["mode"]) => void;
}) {
  const { locationId, date, time, partySize } = booking.request;
  const where = locationName(locationId);
  const reference = formatReference(booking.reference);
  const day = relativeDay(date, now(), booking.seating.timeZone);
  // "Today at 7:00 pm", "Tomorrow at 7:00 pm", "In 3 days".
  const soon =
    day === "today" || day === "tomorrow"
      ? `${day} at ${formatTime(time)}`
      : day;
  const when = soon.charAt(0).toUpperCase() + soon.slice(1);

  return (
    <>
      <div className="flex flex-col gap-2">
        {/* "Tomorrow" can turn over between the server's render and this one. */}
        <p
          suppressHydrationWarning
          className="font-heading text-3xl font-extrabold tracking-heading md:text-4xl"
        >
          {when}
        </p>
        <p className="text-lg">
          {where} · {bookingDay(date)}, {formatTime(time)}
        </p>
        <p className="text-muted-on-graphite">
          {formatPartySize(partySize)} · {reference}
        </p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <Button
          type="button"
          size="lg"
          className="font-bold"
          aria-label={`Change next booking ${reference}`}
          onClick={() => onOpen(booking.reference, "change")}
        >
          Change
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          aria-label={`Cancel next booking ${reference}`}
          onClick={() => onOpen(booking.reference, "cancel")}
        >
          Cancel
        </Button>
        <AddToCalendar
          booking={booking}
          locationName={where}
          variant="ghost"
          size="lg"
          aria-label={`Add next booking ${reference} to your calendar`}
        />
      </div>
    </>
  );
}

/** A few numbers about the guest's bookings. */
function AccountStats({
  stats,
  memberSince,
}: {
  stats: GuestStats;
  memberSince: Date;
}) {
  const items: [term: string, value: string][] = [
    ["Upcoming", String(stats.upcoming)],
    ["Visits", String(stats.visits)],
    // Only once a location has two bookings: one isn't a favourite.
    ...(stats.favouriteLocation
      ? [
          ["Favourite", locationName(stats.favouriteLocation)] as [
            string,
            string,
          ],
        ]
      : []),
    ["Member since", format(memberSince, "MMMM yyyy")],
  ];

  return (
    <section aria-labelledby="at-a-glance" className="flex flex-col gap-4">
      <h2 id="at-a-glance" className="sr-only">
        At a glance
      </h2>
      <dl className="grid h-full grid-cols-2 gap-4">
        {items.map(([term, value]) => (
          <div
            key={term}
            className="flex flex-col justify-between gap-2 rounded-card bg-card p-5"
          >
            <dt className="text-sm font-semibold text-muted-foreground">
              {term}
            </dt>
            {/* A month can differ between the server's zone and the browser's. */}
            <dd
              suppressHydrationWarning
              className="font-heading text-2xl font-bold tracking-heading break-words"
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
