import { describe, expect, it } from "vitest";

import {
  BookingRequestError,
  HoldExpiredError,
  HoldLimitError,
  MAX_LIVE_HOLDS_PER_CLIENT,
  SlotUnavailableError,
} from "@/lib/booking";
import type { AvailabilityRequest } from "@/lib/types";

import { createMockAvailabilityService } from "./availability";

// Wednesday 25 November 2026, noon.
const noon = new Date(2026, 10, 25, 12, 0);

function serviceAt(now: Date) {
  return createMockAvailabilityService({ now: () => now, delayMs: 0 });
}

const tomorrowForTwo: AvailabilityRequest = {
  locationId: "downtown",
  date: "2026-11-26",
  partySize: 2,
};

const times = (slots: { time: string }[]) => slots.map((slot) => slot.time);

describe("mock availability service", () => {
  it("returns evening times in order, the same ones on every call", async () => {
    const service = serviceAt(noon);

    const first = times(await service.getAvailability(tomorrowForTwo));
    const second = times(await service.getAvailability(tomorrowForTwo));

    expect(first.length).toBeGreaterThan(0);
    expect(first).toEqual([...first].sort());
    expect(second).toEqual(first);
  });

  it("offers fewer times to large parties than to couples", async () => {
    const service = serviceAt(noon);

    const couple = await service.getAvailability(tomorrowForTwo);
    const group = await service.getAvailability({
      ...tomorrowForTwo,
      partySize: 10,
    });

    expect(group.length).toBeLessThan(couple.length);
  });

  it("needs 30 minutes' notice for same-day bookings", async () => {
    const service = serviceAt(new Date(2026, 10, 25, 18, 40));

    const slots = await service.getAvailability({
      ...tomorrowForTwo,
      date: "2026-11-25",
    });

    expect(slots.length).toBeGreaterThan(0);
    expect(times(slots).every((time) => time >= "19:10")).toBe(true);
  });

  it("has no tables at Old Town on a Monday", async () => {
    const service = serviceAt(noon);

    const slots = await service.getAvailability({
      locationId: "old-town",
      date: "2026-11-30", // a Monday
      partySize: 2,
    });

    expect(slots).toEqual([]);
  });

  it("rejects invalid requests", async () => {
    const service = serviceAt(noon);

    await expect(
      service.getAvailability({ ...tomorrowForTwo, date: "2026-11-24" }),
    ).rejects.toThrow(BookingRequestError);
    await expect(
      service.getAvailability({ ...tomorrowForTwo, partySize: 13 }),
    ).rejects.toThrow(BookingRequestError);
  });

  it("holds an open table for 10 minutes", async () => {
    const service = serviceAt(noon);
    const [slot] = await service.getAvailability(tomorrowForTwo);

    const hold = await service.holdTable({
      ...tomorrowForTwo,
      time: slot.time,
    });

    expect(hold.request.time).toBe(slot.time);
    expect(hold.expiresAt).toEqual(new Date(2026, 10, 25, 12, 10));
  });

  it("refuses to hold a time that isn't open", async () => {
    const service = serviceAt(noon);

    await expect(
      service.holdTable({ ...tomorrowForTwo, time: "23:45" }),
    ).rejects.toThrow(SlotUnavailableError);
  });

  describe("holds", () => {
    async function firstOpenSlot(service = serviceAt(noon)) {
      const [slot] = await service.getAvailability(tomorrowForTwo);
      return { ...tomorrowForTwo, time: slot.time };
    }

    it("won't hold a table that another hold already has", async () => {
      const service = serviceAt(noon);
      const slot = await firstOpenSlot(service);
      await service.holdTable(slot);

      await expect(
        service.holdTable({ ...slot, partySize: 4 }),
      ).rejects.toThrow(SlotUnavailableError);
    });

    it("frees the table when the hold is released", async () => {
      const service = serviceAt(noon);
      const slot = await firstOpenSlot(service);
      const hold = await service.holdTable(slot);

      await service.releaseHold(hold.id);

      await expect(service.holdTable(slot)).resolves.toMatchObject({
        request: slot,
      });
    });

    it("frees the table once the hold expires", async () => {
      let clock = noon;
      const service = createMockAvailabilityService({
        now: () => clock,
        delayMs: 0,
      });
      const slot = await firstOpenSlot(service);
      await service.holdTable(slot);

      clock = new Date(2026, 10, 25, 12, 10); // exactly 10 minutes later

      await expect(service.holdTable(slot)).resolves.toBeDefined();
    });

    it("gives every hold its own id", async () => {
      const service = serviceAt(noon);
      const slot = await firstOpenSlot(service);
      const first = await service.holdTable(slot);
      await service.releaseHold(first.id);

      const second = await service.holdTable(slot);

      expect(second.id).not.toBe(first.id);
    });

    describe(`per client (at most ${MAX_LIVE_HOLDS_PER_CLIENT} live holds)`, () => {
      const guest = { key: "guest" };

      async function openSlots(service: ReturnType<typeof serviceAt>) {
        const slots = await service.getAvailability(tomorrowForTwo);
        return slots.map((slot) => ({ ...tomorrowForTwo, time: slot.time }));
      }

      async function holdUpToCap(service: ReturnType<typeof serviceAt>) {
        const slots = await openSlots(service);
        const holds = [];
        for (const slot of slots.slice(0, MAX_LIVE_HOLDS_PER_CLIENT)) {
          holds.push(await service.holdTable(slot, guest));
        }
        return { holds, nextSlot: slots[MAX_LIVE_HOLDS_PER_CLIENT] };
      }

      it("refuses another hold once the client is at the cap", async () => {
        const service = serviceAt(noon);
        const { nextSlot } = await holdUpToCap(service);

        await expect(service.holdTable(nextSlot, guest)).rejects.toThrow(
          HoldLimitError,
        );
        await expect(
          service.holdTable(nextSlot, { key: "another guest" }),
        ).resolves.toBeDefined();
        await expect(service.holdTable(nextSlot)).rejects.toThrow(
          SlotUnavailableError,
        );
      });

      it("counts only live holds: released and expired ones free a place", async () => {
        let clock = noon;
        const service = createMockAvailabilityService({
          now: () => clock,
          delayMs: 0,
        });
        const { holds, nextSlot } = await holdUpToCap(service);

        await service.releaseHold(holds[0].id);
        await expect(service.holdTable(nextSlot, guest)).resolves.toBeDefined();

        clock = new Date(2026, 10, 25, 12, 10);
        const [slot] = await openSlots(service);
        await expect(service.holdTable(slot, guest)).resolves.toBeDefined();
      });
    });

    describe("confirmBooking", () => {
      const guest = {
        name: "Alex Doe",
        email: "alex@example.com",
        phone: "416 555 0199",
        notes: "",
      };

      it("turns a live hold into a booking with a reference", async () => {
        const service = serviceAt(noon);
        const slot = await firstOpenSlot(service);
        const hold = await service.holdTable(slot);

        const booking = await service.confirmBooking(hold.id, guest);

        expect(booking).toEqual({
          id: hold.id,
          reference: expect.stringMatching(/^[2-9A-HJ-NP-Z]{6}$/),
          request: slot,
          guestName: "Alex Doe",
        });
      });

      it("keeps the slot taken, even if the old hold id is released", async () => {
        const service = serviceAt(noon);
        const slot = await firstOpenSlot(service);
        const hold = await service.holdTable(slot);
        await service.confirmBooking(hold.id, guest);

        await service.releaseHold(hold.id);

        await expect(service.holdTable(slot)).rejects.toThrow(
          SlotUnavailableError,
        );
      });

      it("refuses an unknown, released, expired or already confirmed hold", async () => {
        let clock = noon;
        const service = createMockAvailabilityService({
          now: () => clock,
          delayMs: 0,
        });
        // The mock has one table per time, so each hold takes its own time.
        const [first, second, third] = (
          await service.getAvailability(tomorrowForTwo)
        ).map((slot) => ({ ...tomorrowForTwo, time: slot.time }));
        const confirmed = await service.holdTable(first);
        await service.confirmBooking(confirmed.id, guest);
        const released = await service.holdTable(second);
        await service.releaseHold(released.id);
        const expiring = await service.holdTable(third);
        clock = new Date(2026, 10, 25, 12, 10);

        for (const id of [
          "hold-missing",
          released.id,
          expiring.id,
          confirmed.id,
        ]) {
          await expect(service.confirmBooking(id, guest)).rejects.toThrow(
            HoldExpiredError,
          );
        }
      });
    });

    it("treats releasing an unknown hold as a no-op", async () => {
      await expect(
        serviceAt(noon).releaseHold("hold-missing"),
      ).resolves.toBeUndefined();
    });
  });
});
