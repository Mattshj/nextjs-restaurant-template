import { DrizzleQueryError } from "drizzle-orm";
import postgres from "postgres";
import { describe, expect, it } from "vitest";

import { isOverlapConflict } from "./availability";
import { BOOKINGS_NO_OVERLAP } from "./schema";

function postgresError(code: string, constraint_name?: string) {
  return new postgres.PostgresError({
    message: "insert failed",
    code,
    constraint_name,
  });
}

describe("isOverlapConflict", () => {
  it("recognises the overlap constraint inside Drizzle's query error", () => {
    const cause = postgresError("23P01", BOOKINGS_NO_OVERLAP);

    expect(
      isOverlapConflict(new DrizzleQueryError("insert …", [], cause)),
    ).toBe(true);
    expect(isOverlapConflict(cause)).toBe(true);
  });

  it.each([
    ["another exclusion constraint", postgresError("23P01", "other")],
    ["a different database error", postgresError("23514", BOOKINGS_NO_OVERLAP)],
    ["an error from outside the database", new Error("connection reset")],
    ["something that isn't an error", "23P01"],
  ])("ignores %s, so it is rethrown", (_, error) => {
    expect(isOverlapConflict(error)).toBe(false);
  });
});
