import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { use } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BookingPanel } from "./booking-panel";
import { UrlBookingForm } from "./url-booking-form";

let search = "";
/** While set, reading the URL suspends, as it does until the page hydrates. */
let urlPending: Promise<void> | null = null;
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    if (urlPending) use(urlPending);
    return new URLSearchParams(search);
  },
}));

// Only Date is faked, so user-event and Radix timers keep running.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 25, 12, 0)); // Wed 25 Nov 2026, noon
  search = "";
  urlPending = null;
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  vi.useRealTimers();
});

const locationSelect = () => screen.getByRole("combobox", { name: "Location" });

describe("UrlBookingForm", () => {
  it("starts at the location in the URL", () => {
    search = "location=riverside";

    render(<UrlBookingForm />);

    expect(locationSelect()).toHaveTextContent("Riverside");
  });

  it("uses the default location without a valid one in the URL", () => {
    search = "location=nowhere";

    render(<UrlBookingForm />);

    expect(locationSelect()).toHaveTextContent("Downtown");
  });

  it("keeps an open calendar open when the URL's location arrives", async () => {
    let urlReady = () => {};
    urlPending = new Promise<void>((resolve) => {
      urlReady = resolve;
    });
    search = "location=riverside";
    const user = userEvent.setup();
    render(<BookingPanel />);

    // The prerendered form works before the URL has been read.
    expect(locationSelect()).toHaveTextContent("Downtown");
    await user.click(screen.getByRole("button", { name: /^Date/ }));

    await act(async () => {
      urlPending = null;
      urlReady();
    });

    expect(locationSelect()).toHaveTextContent("Riverside");
    // The same calendar, still open: the form wasn't swapped out.
    await user.click(screen.getByRole("button", { name: /November 27/ }));
    expect(
      screen.getByRole("button", { name: "Date Fri 27 Nov" }),
    ).toBeInTheDocument();
  });

  it("puts a chosen location in the URL", async () => {
    const user = userEvent.setup();
    render(<UrlBookingForm />);

    await user.click(locationSelect());
    await user.click(screen.getByRole("option", { name: "Old Town" }));

    expect(locationSelect()).toHaveTextContent("Old Town");
    expect(window.location.search).toBe("?location=old-town");
  });
});
