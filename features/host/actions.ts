"use server";

import { refresh } from "next/cache";

import { formatTime, parseLocationId } from "@/lib/booking";
import { seatWalkIn, setArrival } from "@/lib/host";
import {
  BOOKING_CHANGED_MESSAGE,
  HostActionError,
  type ArrivalMark,
} from "@/lib/host/rules";

/** What a booking's arrival buttons show after a click. */
export type ArrivalState = {
  /** Why the last click failed; `null` if it worked or before any. */
  message: string | null;
};

/** What the walk-in form shows after an attempt. */
export type WalkInState = {
  /** Why the attempt failed, or `null`. */
  message: string | null;
  /** Where the last walk-in was seated, e.g. "Seated at T3 until 9:00 pm." */
  seated: string | null;
  /** The details as typed, kept after a failure. */
  partySize: string;
  guestName: string;
};

const ARRIVAL_MARKS: Record<string, ArrivalMark> = {
  seated: "seated",
  no_show: "no_show",
  undo: null,
};

/**
 * Marks a booking seated or a no-show, or undoes the mark, from the
 * buttons on today's day sheet: `bookingId`, and `arrival` from the button
 * clicked (`seated`, `no_show` or `undo`). Refreshes the sheet either way,
 * so the host sees the latest even when the booking had changed.
 */
export async function markArrivalAction(
  _previous: ArrivalState,
  formData: FormData,
): Promise<ArrivalState> {
  const bookingId = formData.get("bookingId");
  const arrival = formData.get("arrival");
  if (
    typeof bookingId !== "string" ||
    typeof arrival !== "string" ||
    !Object.hasOwn(ARRIVAL_MARKS, arrival)
  ) {
    return { message: BOOKING_CHANGED_MESSAGE };
  }

  let message: string | null = null;
  try {
    await setArrival({ bookingId, arrival: ARRIVAL_MARKS[arrival] });
  } catch (error) {
    if (!(error instanceof HostActionError)) throw error;
    message = error.message;
  }
  refresh();
  return { message };
}

/**
 * Seats a walk-in at the location given in `location`, for `partySize`
 * guests, under `guestName` if the host asked for one.
 */
export async function addWalkInAction(
  _previous: WalkInState,
  formData: FormData,
): Promise<WalkInState> {
  const location = formData.get("location");
  const partySize = formData.get("partySize");
  const guestName = formData.get("guestName");
  const typed = {
    partySize: typeof partySize === "string" ? partySize.trim() : "",
    guestName: typeof guestName === "string" ? guestName : "",
  };
  const locationId =
    typeof location === "string" ? parseLocationId(location) : null;
  if (!locationId) {
    throw new Error("The walk-in form has no valid location.");
  }

  try {
    const walkIn = await seatWalkIn({
      locationId,
      partySize: typed.partySize === "" ? Number.NaN : Number(typed.partySize),
      guestName: typed.guestName,
    });
    refresh();
    return {
      message: null,
      seated: `Seated at ${walkIn.table} until ${formatTime(walkIn.endTime)}.`,
      partySize: "",
      guestName: "",
    };
  } catch (error) {
    if (error instanceof HostActionError) {
      return { message: error.message, seated: null, ...typed };
    }
    throw error;
  }
}
