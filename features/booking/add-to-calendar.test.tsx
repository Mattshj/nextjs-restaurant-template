import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddToCalendar } from "./add-to-calendar";

const booking = {
  reference: "7K3Q9P",
  request: {
    locationId: "downtown" as const,
    date: "2026-12-04",
    time: "19:00",
    partySize: 2,
  },
  seating: { endTime: "21:00", timeZone: "Europe/London" },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AddToCalendar", () => {
  it("downloads the booking as a calendar file", async () => {
    const user = userEvent.setup();
    let saved: Blob | undefined;
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation((blob) => {
        saved = blob as Blob;
        return "blob:calendar";
      });
    const revokeObjectURL = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    let downloaded = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this.download;
    });
    render(<AddToCalendar booking={booking} locationName="Downtown" />);

    await user.click(screen.getByRole("button", { name: "Add to calendar" }));

    expect(downloaded).toBe("hearthwick-7k3q9p.ics");
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:calendar");
    expect(saved?.type).toBe("text/calendar;charset=utf-8");
    const text = await saved!.text();
    expect(text).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(text).toContain("DTSTART:20261204T190000Z");
    expect(text).toContain("DTEND:20261204T210000Z");
    expect(text).toContain("SUMMARY:Table at Hearthwick Downtown");
    expect(text).toContain(`UID:7K3Q9P@${window.location.host}`);
  });
});
