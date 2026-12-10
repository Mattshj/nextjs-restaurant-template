"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { DEFAULT_LOCATION_ID, parseLocationId } from "@/lib/booking";
import type { LocationId } from "@/lib/types";

import { BookingForm } from "./booking-form";

/**
 * Booking form whose location lives in the `?location=` URL parameter, so
 * "Book Riverside →" links preselect it and a chosen location survives a
 * reload or a shared link.
 *
 * Reading the URL needs `<Suspense>`, but only {@link LocationFromUrl}
 * sits inside it: the form itself is rendered once, prerendered with the
 * default location, and never swapped out. Swapping a fallback form for a
 * URL-aware one would remount it as the page hydrates, losing anything the
 * guest had already started, such as an open calendar.
 */
export function UrlBookingForm() {
  const [locationId, setLocationId] = useState<LocationId>(DEFAULT_LOCATION_ID);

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
        <LocationFromUrl onLocation={setLocationId} />
      </Suspense>
      <BookingForm locationId={locationId} onLocationChange={changeLocation} />
    </>
  );
}

/**
 * Reports the URL's `?location=` (or the default) whenever it changes,
 * e.g. on hydration or after a "Book Riverside →" link. Renders nothing.
 */
function LocationFromUrl({
  onLocation,
}: {
  onLocation: (id: LocationId) => void;
}) {
  const searchParams = useSearchParams();
  const locationId =
    parseLocationId(searchParams.get("location")) ?? DEFAULT_LOCATION_ID;

  useEffect(() => {
    onLocation(locationId);
  }, [locationId, onLocation]);

  return null;
}
