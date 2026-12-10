import type { CSSProperties } from "react";

import { formatCount, niceTicks } from "./format";

/** One column: a category and its count. */
export type Column = {
  key: string;
  /** Short, for the axis, e.g. `"4 Dec"`. */
  label: string;
  /** In full, for the table and tooltips, e.g. `"Friday 4 December"`. */
  fullLabel: string;
  value: number;
};

type ColumnChartProps = {
  /** What the chart shows, e.g. "Covers per day". */
  title: string;
  /** One line under the title, e.g. what is counted. */
  description?: string;
  /** The table's column headers, e.g. "Day" and "Covers". */
  categoryLabel: string;
  valueLabel: string;
  columns: Column[];
  /** Said instead of a chart when every value is 0. */
  empty: string;
  /** At most this many axis labels, evenly spaced, so they never collide. */
  maxLabels?: number;
};

/** Pixels per column, at most: columns stay narrow however wide the page. */
const SLOT_MAX_PX = 48;

/**
 * A single-series column chart, server-rendered: SVG for the marks and
 * gridlines, HTML for the text, so labels stay readable at any width.
 *
 * Follows the dataviz rules: one hue (graphite on cream), columns at most
 * 24px wide with a 4px rounded end and a square base, hairline solid
 * gridlines, clean ticks, no legend for one series, and only the highest
 * column labelled. Hovering a column (anywhere in its slot) shows its
 * value; the chart's name sums it up for screen readers, and every value
 * is in the table under it, so nothing depends on colour or hover.
 *
 * With a single column it says the number instead: a one-bar chart shows
 * nothing a sentence can't.
 */
export function ColumnChart({
  title,
  description,
  categoryLabel,
  valueLabel,
  columns,
  empty,
  maxLabels = 6,
}: ColumnChartProps) {
  const headingId = `chart-${slug(title)}`;
  const max = Math.max(0, ...columns.map((column) => column.value));
  const peak = columns.find((column) => column.value === max);

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-card bg-card p-6 md:p-8"
    >
      <div className="flex flex-col gap-1">
        <h3
          id={headingId}
          className="font-heading text-xl font-bold tracking-heading"
        >
          {title}
        </h3>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>

      {max === 0 || !peak ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : columns.length === 1 ? (
        <p className="text-lg">
          <strong className="font-heading text-3xl font-bold">
            {formatCount(peak.value)}
          </strong>{" "}
          {valueLabel.toLowerCase()} on {peak.fullLabel}.
        </p>
      ) : (
        <Plot
          columns={columns}
          peak={peak}
          summary={`${title}. Highest: ${formatCount(max)} ${valueLabel.toLowerCase()} on ${peak.fullLabel}. Every value is in the table below.`}
          valueLabel={valueLabel}
          maxLabels={maxLabels}
        />
      )}

      {max > 0 && (
        <details className="text-sm">
          <summary className="w-fit cursor-pointer font-semibold">
            Show as a table
          </summary>
          <table className="mt-3 w-full max-w-md border-collapse text-left">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="py-2 pr-4 font-semibold">
                  {categoryLabel}
                </th>
                <th scope="col" className="py-2 text-right font-semibold">
                  {valueLabel}
                </th>
              </tr>
            </thead>
            <tbody>
              {columns.map((column) => (
                <tr key={column.key} className="border-b border-border">
                  <th scope="row" className="py-1.5 pr-4 font-normal">
                    {column.fullLabel}
                  </th>
                  <td className="py-1.5 text-right tabular-nums">
                    {formatCount(column.value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}

function Plot({
  columns,
  peak,
  summary,
  valueLabel,
  maxLabels,
}: {
  columns: Column[];
  peak: Column;
  summary: string;
  valueLabel: string;
  maxLabels: number;
}) {
  const ticks = niceTicks(peak.value);
  const top = ticks[ticks.length - 1];
  const slot = 100 / columns.length;
  const percentOf = (value: number) => (value / top) * 100;
  const stride = Math.ceil(columns.length / maxLabels);
  const peakIndex = columns.indexOf(peak);
  const center = (index: number) => `${(index + 0.5) * slot}%`;

  return (
    <div
      role="img"
      aria-label={summary}
      // Room above for the top tick and the highest column's label.
      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 pt-5"
      style={{ maxWidth: columns.length * SLOT_MAX_PX + 64 }}
    >
      {/* Y-axis ticks; the hidden widest one sizes the column. */}
      <div
        aria-hidden="true"
        className="relative h-48 text-right text-xs text-muted-foreground tabular-nums"
      >
        <span className="invisible">{formatCount(top)}</span>
        {ticks.map((tick) => (
          <span
            key={tick}
            className="absolute right-0 translate-y-1/2"
            style={{ bottom: `${percentOf(tick)}%` }}
          >
            {formatCount(tick)}
          </span>
        ))}
      </div>

      <div className="relative h-48">
        {/* Clipped at the base, so each column's lower corners are square. */}
        <svg
          aria-hidden="true"
          className="absolute inset-0 h-full w-full overflow-hidden"
        >
          {ticks.map((tick) => (
            <line
              key={tick}
              x1="0"
              x2="100%"
              y1={`${100 - percentOf(tick)}%`}
              y2={`${100 - percentOf(tick)}%`}
              className="stroke-border"
              strokeWidth={1}
              shapeRendering="crispEdges"
            />
          ))}
          {columns.map((column, index) => (
            <g key={column.key} className="group">
              {column.value > 0 && (
                <rect
                  x={`${(index + 0.25) * slot}%`}
                  y={`${100 - percentOf(column.value)}%`}
                  width={`${slot / 2}%`}
                  height="100%"
                  rx={4}
                  className="fill-foreground transition-opacity group-hover:opacity-70"
                />
              )}
              {/* The whole slot is the hover target, not just the column. */}
              <rect
                x={`${index * slot}%`}
                y="0"
                width={`${slot}%`}
                height="100%"
                fill="transparent"
              >
                <title>{`${column.fullLabel}: ${formatCount(column.value)} ${valueLabel.toLowerCase()}`}</title>
              </rect>
            </g>
          ))}
        </svg>
        {/* Only the highest column is labelled. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -translate-x-1/2 text-xs font-semibold tabular-nums"
          style={
            {
              left: center(peakIndex),
              bottom: `calc(${percentOf(peak.value)}% + 4px)`,
            } satisfies CSSProperties
          }
        >
          {formatCount(peak.value)}
        </span>
      </div>

      <div />
      <div
        aria-hidden="true"
        className="relative mt-2 h-4 text-xs text-muted-foreground"
      >
        {columns.map((column, index) =>
          index % stride === 0 ? (
            <span
              key={column.key}
              className="absolute -translate-x-1/2 whitespace-nowrap"
              style={{ left: center(index) }}
            >
              {column.label}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
