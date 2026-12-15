import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DayNav } from "./day-nav";

describe("DayNav", () => {
  it("links to each location on the same day, marking the current one", () => {
    render(
      <DayNav locationId="riverside" date="2026-12-09" today="2026-12-09" />,
    );

    const nav = screen.getByRole("navigation", { name: "Locations" });
    expect(
      within(nav).getByRole("link", { name: "Riverside" }),
    ).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Old Town" })).toHaveAttribute(
      "href",
      "/host?location=old-town&date=2026-12-09",
    );
    expect(
      within(nav).getByRole("link", { name: "Downtown" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("steps a day either way at the same location", () => {
    render(
      <DayNav locationId="downtown" date="2026-12-31" today="2026-12-31" />,
    );

    const days = screen.getByRole("navigation", { name: "Days" });
    expect(
      within(days).getByRole("link", { name: "Previous day" }),
    ).toHaveAttribute("href", "/host?location=downtown&date=2026-12-30");
    expect(
      within(days).getByRole("link", { name: "Next day" }),
    ).toHaveAttribute("href", "/host?location=downtown&date=2027-01-01");
  });

  it("offers a way back to today only when away from it", () => {
    const { rerender } = render(
      <DayNav locationId="downtown" date="2026-12-09" today="2026-12-09" />,
    );
    expect(
      screen.queryByRole("link", { name: "Today" }),
    ).not.toBeInTheDocument();

    rerender(
      <DayNav locationId="downtown" date="2026-12-20" today="2026-12-09" />,
    );
    expect(screen.getByRole("link", { name: "Today" })).toHaveAttribute(
      "href",
      "/host?location=downtown&date=2026-12-09",
    );
  });

  it("stays on the page it's told it's on", () => {
    render(
      <DayNav
        locationId="riverside"
        date="2026-12-10"
        today="2026-12-09"
        path="/host/orders"
      />,
    );

    const hrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).not.toHaveLength(0);
    for (const href of hrefs) expect(href).toMatch(/^\/host\/orders\?/);
    expect(screen.getByLabelText("Go to date").closest("form")).toHaveAttribute(
      "action",
      "/host/orders",
    );
  });

  it("jumps to any date at the current location", () => {
    render(
      <DayNav locationId="old-town" date="2026-12-09" today="2026-12-09" />,
    );

    const date = screen.getByLabelText("Go to date");
    expect(date).toHaveValue("2026-12-09");
    const form = date.closest("form");
    expect(form).toHaveAttribute("action", "/host");
    expect(form?.querySelector('input[name="location"]')).toHaveValue(
      "old-town",
    );
  });
});
