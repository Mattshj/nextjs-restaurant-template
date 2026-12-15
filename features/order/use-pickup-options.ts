import { useCallback, useEffect, useState } from "react";

import type { LocationId, PickupOptions } from "@/lib/types";

import type { OrderResult } from "./action-result";

export type LoadPickupOptions = (
  locationId: LocationId,
) => Promise<OrderResult<PickupOptions>>;

type Loaded = {
  locationId: LocationId;
  /** `null` if they couldn't be loaded. */
  options: PickupOptions | null;
};

/**
 * The pickup times left at a location, loaded when it's chosen and again on
 * `reload`, e.g. after a time has filled up. An answer for a location the
 * guest has since moved on from is ignored.
 *
 * @returns `options`: `undefined` while loading, `null` if it failed.
 */
export function usePickupOptions(
  locationId: LocationId,
  load: LoadPickupOptions,
) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    let current = true;
    const finish = (options: PickupOptions | null) => {
      if (current) setLoaded({ locationId, options });
    };
    load(locationId).then(
      (result) => finish(result.ok ? result.value : null),
      () => finish(null),
    );
    return () => {
      current = false;
    };
  }, [locationId, load, request]);

  const reload = useCallback(() => {
    setLoaded(null);
    setRequest((count) => count + 1);
  }, []);

  return {
    options: loaded?.locationId === locationId ? loaded.options : undefined,
    reload,
  };
}
