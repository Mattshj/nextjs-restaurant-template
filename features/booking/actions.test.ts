import { describe, expect, it, vi } from "vitest";

import { createMockAvailabilityService } from "@/lib/mock/availability";

import {
  findTablesAction,
  holdTableAction,
  releaseHoldAction,
} from "./actions";

// Wednesday 25 November 2026, noon.
const service = createMockAvailabilityService({
  now: () => new Date(2026, 10, 25, 12, 0),
  delayMs: 0,
});
vi.mock("@/lib/availability", () => ({
  getAvailabilityService: () => service,
}));

const search = { locationId: "downtown", date: "2026-11-27", partySize: 2 };

describe("findTablesAction", () => {
  it("returns the open times for a valid search", async () => {
    const result = await findTablesAction(search);

    expect(result.ok && result.value.length).toBeGreaterThan(0);
  });

  it.each([
    ["no input", undefined],
    ["a party size sent as text", { ...search, partySize: "2" }],
    ["an unknown location", { ...search, locationId: "nowhere" }],
    ["a party too large to book online", { ...search, partySize: 40 }],
    ["a past date", { ...search, date: "2026-11-01" }],
  ])("rejects %s as an invalid request", async (_, input) => {
    expect(await findTablesAction(input)).toMatchObject({
      ok: false,
      error: "invalid-request",
    });
  });
});

describe("holdTableAction", () => {
  it("holds the table and echoes only the fields it understood", async () => {
    const result = await holdTableAction({
      ...search,
      time: "21:00",
      tableId: "T1",
    });

    expect(result.ok && result.value.request).toEqual({
      ...search,
      time: "21:00",
    });
  });

  it("reports a time another guest is holding as unavailable", async () => {
    const request = { ...search, date: "2026-11-28", time: "21:00" };
    await holdTableAction(request);

    expect(await holdTableAction(request)).toMatchObject({
      ok: false,
      error: "slot-unavailable",
    });
  });

  it("rejects a malformed time as an invalid request", async () => {
    expect(await holdTableAction({ ...search, time: "9pm" })).toMatchObject({
      ok: false,
      error: "invalid-request",
    });
  });
});

describe("releaseHoldAction", () => {
  it("ignores anything but a hold id", async () => {
    const release = vi.spyOn(service, "releaseHold");

    await releaseHoldAction({ id: "hold-1" });

    expect(release).not.toHaveBeenCalled();
  });
});
