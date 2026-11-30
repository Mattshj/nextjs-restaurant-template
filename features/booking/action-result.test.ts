import { describe, expect, it } from "vitest";

import { BookingRequestError, SlotUnavailableError } from "@/lib/booking";

import { toActionResult, unwrapActionResult } from "./action-result";

describe("toActionResult", () => {
  it("wraps a successful value", async () => {
    expect(await toActionResult(async () => 42)).toEqual({
      ok: true,
      value: 42,
    });
  });

  it("turns booking errors into failed results the guest can read", async () => {
    expect(
      await toActionResult(async () => {
        throw new BookingRequestError("That date has already passed.");
      }),
    ).toEqual({
      ok: false,
      error: "invalid-request",
      message: "That date has already passed.",
    });
    expect(
      await toActionResult(async () => {
        throw new SlotUnavailableError("That time is no longer available.");
      }),
    ).toEqual({
      ok: false,
      error: "slot-unavailable",
      message: "That time is no longer available.",
    });
  });

  it("rethrows anything else, so its details stay on the server", async () => {
    await expect(
      toActionResult(async () => {
        throw new Error("connection refused");
      }),
    ).rejects.toThrow("connection refused");
  });
});

describe("unwrapActionResult", () => {
  it("returns the value of a successful result", () => {
    expect(unwrapActionResult({ ok: true, value: "19:00" })).toBe("19:00");
  });

  it.each([
    ["invalid-request", BookingRequestError],
    ["slot-unavailable", SlotUnavailableError],
  ] as const)("rethrows %s as its original error", (error, ErrorClass) => {
    const unwrap = () =>
      unwrapActionResult({ ok: false, error, message: "Try again." });

    expect(unwrap).toThrow(ErrorClass);
    expect(unwrap).toThrow("Try again.");
  });
});
