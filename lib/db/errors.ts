import postgres from "postgres";

/** PostgreSQL error codes the app handles. */
export const UNIQUE_VIOLATION = "23505";
export const EXCLUSION_VIOLATION = "23P01";
export const FOREIGN_KEY_VIOLATION = "23503";

/**
 * Whether a query failed on the named constraint with the given error code.
 * Drizzle wraps driver errors, so this follows `cause` down to the
 * PostgreSQL error.
 */
export function violates(
  error: unknown,
  code: string,
  constraint: string,
): boolean {
  for (
    let current: unknown = error;
    current instanceof Error;
    current = current.cause
  ) {
    if (current instanceof postgres.PostgresError) {
      return current.code === code && current.constraint_name === constraint;
    }
  }
  return false;
}
