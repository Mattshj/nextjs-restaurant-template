import "server-only";

import { getDb } from "@/lib/db";
import { createDatabaseAvailabilityService } from "@/lib/db/availability";
import { createMockAvailabilityService } from "@/lib/mock/availability";
import type { AvailabilityService } from "@/lib/types";

let service: AvailabilityService | undefined;

/**
 * The availability service behind the booking Server Actions, and the single
 * place that picks it (see docs/architecture/c4.md):
 *
 * - `AVAILABILITY_SOURCE=database` (the default): PostgreSQL via `DATABASE_URL`.
 * - `AVAILABILITY_SOURCE=mock`: the in-memory mock, for demos and end-to-end
 *   tests without a database. Its holds live in this server process only.
 *
 * Created on first use, so building and prerendering never need a database.
 *
 * @throws if `AVAILABILITY_SOURCE` has another value, or the database
 *   source is chosen without `DATABASE_URL`.
 */
export function getAvailabilityService(): AvailabilityService {
  service ??= createService(process.env.AVAILABILITY_SOURCE ?? "database");
  return service;
}

function createService(source: string): AvailabilityService {
  switch (source) {
    case "database":
      return createDatabaseAvailabilityService(getDb());
    case "mock":
      return createMockAvailabilityService();
    default:
      throw new Error(
        `AVAILABILITY_SOURCE must be "database" or "mock" (got "${source}").`,
      );
  }
}
