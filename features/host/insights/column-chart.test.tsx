import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ColumnChart, type Column } from "./column-chart";

const week: Column[] = [
  ["Mon", "Monday", 4],
  ["Tue", "Tuesday", 0],
  ["Wed", "Wednesday", 9],
  ["Thu", "Thursday", 12],
  ["Fri", "Friday", 31],
  ["Sat", "Saturday", 28],
  ["Sun", "Sunday", 1],
].map(([label, fullLabel, value]) => ({
  key: String(label),
  label: String(label),
  fullLabel: String(fullLabel),
  value: Number(value),
}));

function renderChart(columns: Column[], maxLabels?: number) {
  return render(
    <ColumnChart
      title="Parties by day of the week"
      description="Bookings not cancelled, and walk-ins."
      categoryLabel="Day of the week"
      valueLabel="Parties"
      columns={columns}
      empty="No parties in this range."
      maxLabels={maxLabels}
    />,
  );
}

const chart = () =>
  screen.getByRole("region", { name: "Parties by day of the week" });

describe("ColumnChart", () => {
  it("draws a column for each value above zero, with a summary for screen readers", () => {
    const { container } = renderChart(week, 7);

    expect(
      within(chart()).getByRole("img", {
        name: "Parties by day of the week. Highest: 31 parties on Friday. Every value is in the table below.",
      }),
    ).toBeInTheDocument();
    // Tuesday's 0 draws nothing; each slot still has its hover target.
    expect(container.querySelectorAll("rect.fill-foreground")).toHaveLength(6);
    expect(
      [...container.querySelectorAll("title")].map(
        (title) => title.textContent,
      ),
    ).toContain("Friday: 31 parties");
  });

  it("scales columns to clean ticks and labels only the highest", () => {
    const { container } = renderChart(week, 7);

    // 0–40 in steps of 10: Friday's 31 reaches 77.5% of the height.
    const friday = container.querySelectorAll("rect.fill-foreground")[3];
    expect(friday).toHaveAttribute("y", "22.5%");
    expect(friday).toHaveAttribute("rx", "4");
    const texts = (selector: string) =>
      [...container.querySelectorAll(selector)].map((node) => node.textContent);
    // The y-axis ticks (after the hidden one that sizes their column).
    expect(texts("span.translate-y-1\\/2")).toEqual([
      "0",
      "10",
      "20",
      "30",
      "40",
    ]);
    // One value label, on the highest column.
    expect(texts("span.font-semibold.tabular-nums")).toEqual(["31"]);
    // Every weekday is labelled on the axis.
    expect(texts("span.whitespace-nowrap")).toEqual(
      week.map((day) => day.label),
    );
  });

  it("thins axis labels so they never crowd", () => {
    const month: Column[] = Array.from({ length: 28 }, (_, i) => ({
      key: `day-${i + 1}`,
      label: `${i + 1} Nov`,
      fullLabel: `${i + 1} November`,
      value: i % 5,
    }));
    const { container } = renderChart(month, 6);

    // Every fifth day: six labels at most.
    expect(
      [...container.querySelectorAll("span.whitespace-nowrap")].map(
        (node) => node.textContent,
      ),
    ).toEqual(["1 Nov", "6 Nov", "11 Nov", "16 Nov", "21 Nov", "26 Nov"]);
  });

  it("has every value in a table", () => {
    renderChart(week, 7);

    const table = within(chart()).getByRole("table", {
      name: "Parties by day of the week",
      hidden: true,
    });
    const rows = within(table).getAllByRole("row", { hidden: true });
    expect(rows.map((row) => row.textContent)).toEqual([
      "Day of the weekParties",
      "Monday4",
      "Tuesday0",
      "Wednesday9",
      "Thursday12",
      "Friday31",
      "Saturday28",
      "Sunday1",
    ]);
    expect(within(chart()).getByText("Show as a table")).toBeInTheDocument();
  });

  it("says so instead of drawing an empty chart", () => {
    renderChart(week.map((column) => ({ ...column, value: 0 })));

    expect(
      within(chart()).getByText("No parties in this range."),
    ).toBeInTheDocument();
    expect(within(chart()).queryByRole("img")).not.toBeInTheDocument();
    expect(
      within(chart()).queryByText("Show as a table"),
    ).not.toBeInTheDocument();

    renderChart([]);
    expect(screen.getAllByText("No parties in this range.")).toHaveLength(2);
  });

  it("says the number for a single day, instead of a one-column chart", () => {
    renderChart([
      { key: "d", label: "4 Dec", fullLabel: "Friday 4 December", value: 42 },
    ]);

    expect(within(chart()).queryByRole("img")).not.toBeInTheDocument();
    expect(
      within(chart()).getByText("42", { selector: "strong" }).closest("p"),
    ).toHaveTextContent("42 parties on Friday 4 December.");
  });
});
