import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BOOKING_CHANGED_MESSAGE,
  HostActionError,
  NOT_DUE_MESSAGE,
  noTableMessage,
} from "@/lib/host/rules";

import { addWalkInAction, markArrivalAction } from "./actions";

const host = vi.hoisted(() => ({ setArrival: vi.fn(), seatWalkIn: vi.fn() }));
vi.mock("@/lib/host", () => host);

const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));

const BOOKING_ID = "8d3b5c1e-4b8f-4c39-9c51-2f8f6b0a7e21";
const noWalkIn = { message: null, seated: null, partySize: "", guestName: "" };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  host.setArrival.mockReset().mockResolvedValue(undefined);
  host.seatWalkIn
    .mockReset()
    .mockResolvedValue({ id: "w1", table: "T3", endTime: "21:00" });
  refresh.mockReset();
});

describe("markArrivalAction", () => {
  it.each([
    ["seated", "seated"],
    ["no_show", "no_show"],
    ["undo", null],
  ])("marks %s and refreshes the sheet", async (button, arrival) => {
    await expect(
      markArrivalAction(
        { message: null },
        form({ bookingId: BOOKING_ID, arrival: button }),
      ),
    ).resolves.toEqual({ message: null });

    expect(host.setArrival).toHaveBeenCalledWith({
      bookingId: BOOKING_ID,
      arrival,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("says why a mark can't be made, and still refreshes", async () => {
    host.setArrival.mockRejectedValue(new HostActionError(NOT_DUE_MESSAGE));

    await expect(
      markArrivalAction(
        { message: null },
        form({ bookingId: BOOKING_ID, arrival: "no_show" }),
      ),
    ).resolves.toEqual({ message: NOT_DUE_MESSAGE });
    expect(refresh).toHaveBeenCalled();
  });

  it.each([
    ["an unknown mark", { bookingId: BOOKING_ID, arrival: "cancelled" }],
    ["an inherited key", { bookingId: BOOKING_ID, arrival: "toString" }],
    ["no booking", { arrival: "seated" }],
  ])("rejects %s without touching the booking", async (_, fields) => {
    await expect(
      markArrivalAction({ message: null }, form(fields)),
    ).resolves.toEqual({ message: BOOKING_CHANGED_MESSAGE });
    expect(host.setArrival).not.toHaveBeenCalled();
  });

  it("lets unexpected errors through", async () => {
    host.setArrival.mockRejectedValue(new Error("connection lost"));

    await expect(
      markArrivalAction(
        { message: null },
        form({ bookingId: BOOKING_ID, arrival: "seated" }),
      ),
    ).rejects.toThrow("connection lost");
  });
});

describe("addWalkInAction", () => {
  it("seats the walk-in, says where and refreshes the sheet", async () => {
    await expect(
      addWalkInAction(
        noWalkIn,
        form({ location: "riverside", partySize: " 4 ", guestName: "Jo" }),
      ),
    ).resolves.toEqual({
      message: null,
      seated: "Seated at T3 until 9:00 pm.",
      partySize: "",
      guestName: "",
    });

    expect(host.seatWalkIn).toHaveBeenCalledWith({
      locationId: "riverside",
      partySize: 4,
      guestName: "Jo",
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("passes a missing party size on as invalid", async () => {
    await addWalkInAction(noWalkIn, form({ location: "riverside" }));

    expect(host.seatWalkIn).toHaveBeenCalledWith({
      locationId: "riverside",
      partySize: Number.NaN,
      guestName: "",
    });
  });

  it("says why it failed and keeps what was typed", async () => {
    host.seatWalkIn.mockRejectedValue(new HostActionError(noTableMessage(6)));

    await expect(
      addWalkInAction(
        noWalkIn,
        form({ location: "downtown", partySize: "6", guestName: "Jo" }),
      ),
    ).resolves.toEqual({
      message: "No table for 6 is free right now.",
      seated: null,
      partySize: "6",
      guestName: "Jo",
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refuses an unknown location", async () => {
    await expect(
      addWalkInAction(noWalkIn, form({ location: "atlantis", partySize: "2" })),
    ).rejects.toThrow();
    expect(host.seatWalkIn).not.toHaveBeenCalled();
  });
});
