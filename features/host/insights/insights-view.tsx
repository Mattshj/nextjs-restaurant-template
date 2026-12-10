import { format } from "date-fns";

import { parseIsoDate } from "@/lib/booking";
import { locations } from "@/lib/data/locations";
import { formatRange } from "@/lib/host/range";
import type { Insights } from "@/lib/host";

import { ColumnChart, type Column } from "./column-chart";
import { formatCount, formatHour, formatLeadTime, formatRate } from "./format";

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/**
 * A location's insights for a range: the headline numbers, then covers
 * per day and when parties come in. Every figure is also in words or a
 * table.
 */
export function InsightsView({
  insights: { locationId, from, to, rangeError, numbers },
}: {
  insights: Insights;
}) {
  const locationName =
    locations.find((location) => location.id === locationId)?.name ??
    locationId;
  const tiles: { label: string; value: string; detail: string }[] = [
    {
      label: "Covers",
      value: formatCount(numbers.covers),
      detail: "Guests seated, walk-ins included",
    },
    {
      label: "Bookings",
      value: formatCount(numbers.bookings),
      detail: "Online, not cancelled",
    },
    {
      label: "Walk-ins",
      value: formatCount(numbers.walkIns),
      detail: "Seated without a booking",
    },
    {
      label: "No-show rate",
      value:
        numbers.noShowRate === null
          ? "None marked"
          : formatRate(numbers.noShowRate),
      detail: `${formatCount(numbers.noShows)} of ${formatCount(numbers.seated + numbers.noShows)} bookings marked`,
    },
    {
      label: "Cancellation rate",
      value:
        numbers.cancellationRate === null
          ? "No bookings"
          : formatRate(numbers.cancellationRate),
      detail: `${formatCount(numbers.cancelled)} of ${formatCount(numbers.made)} bookings made`,
    },
    {
      label: "Median lead time",
      value:
        numbers.medianLeadMinutes === null
          ? "No bookings"
          : formatLeadTime(numbers.medianLeadMinutes),
      detail: "From booking to sitting down",
    },
  ];

  const byDay: Column[] = numbers.coversByDay.map(({ date, covers }) => {
    const day = parseIsoDate(date);
    return {
      key: date,
      label: day ? format(day, "d MMM") : date,
      fullLabel: day ? format(day, "EEEE d MMMM yyyy") : date,
      value: covers,
    };
  });
  const byWeekday: Column[] = numbers.partiesByWeekday.map(
    ({ weekday, parties }) => ({
      key: String(weekday),
      label: WEEKDAYS[weekday - 1].slice(0, 3),
      fullLabel: WEEKDAYS[weekday - 1],
      value: parties,
    }),
  );
  const byHour: Column[] = numbers.partiesByHour.map(({ hour, parties }) => ({
    key: String(hour),
    label: formatHour(hour),
    fullLabel: `${formatHour(hour)} to ${formatHour((hour + 1) % 24)}`,
    value: parties,
  }));

  return (
    <div className="flex flex-col gap-8">
      {rangeError && (
        <p role="alert" className="font-semibold">
          {rangeError} Showing the last 28 days instead.
        </p>
      )}

      <section
        aria-labelledby="insights-summary"
        className="flex flex-col gap-4"
      >
        <h2
          id="insights-summary"
          className="font-heading text-2xl font-bold tracking-heading"
        >
          {locationName} · {formatRange(from, to)}
        </h2>
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-3">
          {tiles.map((tile) => (
            <div
              key={tile.label}
              className="flex flex-col gap-1 rounded-card bg-card p-5"
            >
              <dt className="text-sm font-semibold text-muted-foreground">
                {tile.label}
              </dt>
              <dd className="font-heading text-3xl font-bold tracking-heading">
                {tile.value}
              </dd>
              <dd className="text-sm text-muted-foreground">{tile.detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      <ColumnChart
        title="Covers per day"
        description="Guests seated each day, walk-ins included."
        categoryLabel="Day"
        valueLabel="Covers"
        columns={byDay}
        empty="No guests were seated in this range."
      />
      <div className="grid gap-8 lg:grid-cols-2">
        <ColumnChart
          title="Parties by day of the week"
          description="Bookings not cancelled, and walk-ins."
          categoryLabel="Day of the week"
          valueLabel="Parties"
          columns={byWeekday}
          empty="No parties in this range."
          maxLabels={7}
        />
        <ColumnChart
          title="Parties by start time"
          description="Bookings not cancelled, and walk-ins, by the hour they start."
          categoryLabel="Start time"
          valueLabel="Parties"
          columns={byHour}
          empty="No parties in this range."
          maxLabels={8}
        />
      </div>
    </div>
  );
}
