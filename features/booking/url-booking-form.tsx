"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import {
  DEFAULT_LOCATION_ID,
  parseLocationId,
  parsePartySize,
} from "@/lib/booking";
import type { LocationId } from "@/lib/types";

import { BookingForm } from "./booking-form";

/** The party size the form starts with when the URL doesn't give one. */
const DEFAULT_PARTY_SIZE = 2;

/**
 * Booking form whose location lives in the `?location=` URL parameter, so
 * "Book Riverside →" links preselect it and a chosen location survives a
 * reload or a shared link. `?party=` presets the party size, e.g. from
 * "Book again"; it is read, not written back.
 *
 * Reading the URL needs `<Suspense>`, but only {@link ChoicesFromUrl}
 * sits inside it: the form itself is rendered once, prerendered with the
 * default location, and never swapped out. Swapping a fallback form for a
 * URL-aware one would remount it as the page hydrates, losing anything the
 * guest had already started, such as an open calendar.
 */
export function UrlBookingForm() {
  const [locationId, setLocationId] = useState<LocationId>(DEFAULT_LOCATION_ID);
  const [partySize, setPartySize] = useState(DEFAULT_PARTY_SIZE);

  function changeLocation(id: LocationId) {
    setLocationId(id);
    const params = new URLSearchParams(window.location.search);
    params.set("location", id);
    // Next.js syncs native history updates with useSearchParams, so this
    // re-renders without a server round trip.
    window.history.replaceState(
      null,
      "",
      `?${params.toString()}${window.location.hash}`,
    );
  }

  return (
    <>
      <Suspense fallback={null}>
        <ChoicesFromUrl onLocation={setLocationId} onPartySize={setPartySize} />
      </Suspense>
      <BookingForm
        locationId={locationId}
        onLocationChange={changeLocation}
        partySize={partySize}
        onPartySizeChange={setPartySize}
      />
    </>
  );
}

/**
 * Reports the URL's `?location=` (or the default) and `?party=` whenever
 * they change, e.g. on hydration or after a "Book Riverside →" link.
 * Each is reported only when it changes, so a party size the guest picks
 * isn't reset when the location changes the URL. Renders nothing.
 */
function ChoicesFromUrl({
  onLocation,
  onPartySize,
}: {
  onLocation: (id: LocationId) => void;
  onPartySize: (size: number) => void;
}) {
  const searchParams = useSearchParams();
  const locationId =
    parseLocationId(searchParams.get("location")) ?? DEFAULT_LOCATION_ID;
  const partySize = parsePartySize(searchParams.get("party"));

  useEffect(() => {
    onLocation(locationId);
  }, [locationId, onLocation]);

  useEffect(() => {
    if (partySize !== null) onPartySize(partySize);
  }, [partySize, onPartySize]);

  return null;
}
