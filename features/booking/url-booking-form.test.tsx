import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { use } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BookingDefaults } from "@/lib/types";

import { BookingPanel } from "./booking-panel";
import { UrlBookingForm } from "./url-booking-form";

// The form loads a signed-in guest's defaults with a Server Action; the
// tests that use them inject their own.
vi.mock("./actions", () => ({
  getBookingDefaultsAction: async () => null,
}));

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

  it("starts with the URL's party size, and ignores an invalid one", () => {
    search = "location=old-town&party=6";
    const { unmount } = render(<UrlBookingForm />);

    expect(screen.getByText("6 guests")).toBeInTheDocument();
    unmount();

    search = "party=40";
    render(<UrlBookingForm />);
    expect(screen.getByText("2 guests")).toBeInTheDocument();
  });

  it("keeps a party size the guest picks when the location changes", async () => {
    search = "party=6";
    const user = userEvent.setup();
    render(<UrlBookingForm />);

    await user.click(screen.getByRole("button", { name: "More guests" }));
    await user.click(locationSelect());
    await user.click(screen.getByRole("option", { name: "Riverside" }));

    expect(screen.getByText("7 guests")).toBeInTheDocument();
  });

  it("puts a chosen location in the URL", async () => {
    const user = userEvent.setup();
    render(<UrlBookingForm />);

    await user.click(locationSelect());
    await user.click(screen.getByRole("option", { name: "Old Town" }));

    expect(locationSelect()).toHaveTextContent("Old Town");
    expect(window.location.search).toBe("?location=old-town");
  });

  describe("with a signed-in guest's defaults", () => {
    const defaults: BookingDefaults = { partySize: 5, locationId: "old-town" };

    it("starts at their favourite location and usual party size", async () => {
      render(<UrlBookingForm loadDefaults={async () => defaults} />);

      expect(await screen.findByText("5 guests")).toBeInTheDocument();
      expect(locationSelect()).toHaveTextContent("Old Town");
    });

    it("lets the URL win over them", async () => {
      search = "location=riverside&party=3";
      const loaded = Promise.resolve(defaults);
      render(<UrlBookingForm loadDefaults={() => loaded} />);
      await act(() => loaded);

      expect(locationSelect()).toHaveTextContent("Riverside");
      expect(screen.getByText("3 guests")).toBeInTheDocument();
    });

    it("uses only the one the URL leaves open", async () => {
      search = "party=3";
      render(<UrlBookingForm loadDefaults={async () => defaults} />);

      await vi.waitFor(() =>
        expect(locationSelect()).toHaveTextContent("Old Town"),
      );
      expect(screen.getByText("3 guests")).toBeInTheDocument();
    });

    it("never overrides what the guest picked while they loaded", async () => {
      let arrive: (value: BookingDefaults) => void = () => {};
      const loaded = new Promise<BookingDefaults>((resolve) => {
        arrive = resolve;
      });
      const user = userEvent.setup();
      render(<UrlBookingForm loadDefaults={() => loaded} />);

      await user.click(screen.getByRole("button", { name: "More guests" }));
      await act(async () => arrive(defaults));

      expect(screen.getByText("3 guests")).toBeInTheDocument();
      // The location wasn't picked, so the favourite still applies.
      expect(locationSelect()).toHaveTextContent("Old Town");
    });

    it("starts as usual when they can't be loaded", async () => {
      const failed = Promise.reject(new Error("offline"));
      render(<UrlBookingForm loadDefaults={() => failed} />);
      await act(() => failed.catch(() => {}));

      expect(locationSelect()).toHaveTextContent("Downtown");
      expect(screen.getByText("2 guests")).toBeInTheDocument();
    });
  });
});
