"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import {
  DEFAULT_LOCATION_ID,
  parseLocationId,
  parsePartySize,
} from "@/lib/booking";
import type { BookingDefaults, LocationId } from "@/lib/types";

import { getBookingDefaultsAction } from "./actions";
import { BookingForm } from "./booking-form";

/** The party size the form starts with when nothing else sets it. */
const DEFAULT_PARTY_SIZE = 2;

type UrlBookingFormProps = {
  /**
   * A signed-in guest's saved defaults, or `null`: a Server Action by
   * default; tests inject their own.
   */
  loadDefaults?: () => Promise<BookingDefaults | null>;
};

/**
 * Booking form whose location lives in the `?location=` URL parameter, so
 * "Book Riverside →" links preselect it and a chosen location survives a
 * reload or a shared link. `?party=` presets the party size, e.g. from
 * "Book again"; it is read, not written back.
 *
 * Where nothing in the URL sets them, a signed-in guest's favourite
 * location and usual party size are used, unless the guest has already
 * picked their own: the URL wins, then the guest's choice, then their
 * saved defaults.
 *
 * Reading the URL needs `<Suspense>`, but only {@link ChoicesFromUrl}
 * sits inside it: the form itself is rendered once, prerendered with the
 * default location, and never swapped out. Swapping a fallback form for a
 * URL-aware one would remount it as the page hydrates, losing anything the
 * guest had already started, such as an open calendar.
 */
export function UrlBookingForm({
  loadDefaults = getBookingDefaultsAction,
}: UrlBookingFormProps) {
  const [locationId, setLocationId] = useState<LocationId>(DEFAULT_LOCATION_ID);
  const [partySize, setPartySize] = useState(DEFAULT_PARTY_SIZE);
  // What has already decided each choice, so a later, weaker source
  // (saved defaults) never overrides it.
  const decided = useRef({ location: false, party: false });

  const locationFromUrl = useCallback((id: LocationId | null) => {
    if (!id) return;
    decided.current.location = true;
    setLocationId(id);
  }, []);
  const partySizeFromUrl = useCallback((size: number | null) => {
    if (size === null) return;
    decided.current.party = true;
    setPartySize(size);
  }, []);

  useEffect(() => {
    let current = true;
    loadDefaults()
      .then((defaults) => {
        if (!current || !defaults) return;
        if (defaults.locationId && !decided.current.location) {
          setLocationId(defaults.locationId);
        }
        if (defaults.partySize !== null && !decided.current.party) {
          setPartySize(defaults.partySize);
        }
      })
      // Defaults are a convenience: without them the form starts as usual.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [loadDefaults]);

  function changeLocation(id: LocationId) {
    decided.current.location = true;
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

  function changePartySize(size: number) {
    decided.current.party = true;
    setPartySize(size);
  }

  return (
    <>
      <Suspense fallback={null}>
        <ChoicesFromUrl
          onLocation={locationFromUrl}
          onPartySize={partySizeFromUrl}
        />
      </Suspense>
      <BookingForm
        locationId={locationId}
        onLocationChange={changeLocation}
        partySize={partySize}
        onPartySizeChange={changePartySize}
      />
    </>
  );
}

/**
 * Reports the URL's `?location=` and `?party=` (`null` where it says
 * nothing valid) whenever they change, e.g. on hydration or after a "Book
 * Riverside →" link. Each is reported only when it changes, so a party
 * size the guest picks isn't reset when the location changes the URL.
 * Renders nothing.
 */
function ChoicesFromUrl({
  onLocation,
  onPartySize,
}: {
  onLocation: (id: LocationId | null) => void;
  onPartySize: (size: number | null) => void;
}) {
  const searchParams = useSearchParams();
  const locationId = parseLocationId(searchParams.get("location"));
  const partySize = parsePartySize(searchParams.get("party"));

  useEffect(() => {
    onLocation(locationId);
  }, [locationId, onLocation]);

  useEffect(() => {
    onPartySize(partySize);
  }, [partySize, onPartySize]);

  return null;
}
