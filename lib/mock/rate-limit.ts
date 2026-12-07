import type { RateLimiter } from "@/lib/types";

type MemoryRateLimiterOptions = {
  /** Attempts allowed per key in each window. */
  limit: number;
  windowMinutes: number;
  /** Clock for the windows. Defaults to the real time. */
  now?: () => Date;
};

/**
 * In-memory fixed-window rate limiter, with the same behaviour as the
 * PostgreSQL one (lib/db/rate-limit.ts). Counts live in this server process
 * only, so it suits demos and tests, not production with several instances.
 */
export function createMemoryRateLimiter({
  limit,
  windowMinutes,
  now = () => new Date(),
}: MemoryRateLimiterOptions): RateLimiter {
  const windows = new Map<string, { startedAt: number; attempts: number }>();

  return {
    async consume(key) {
      const current = now().getTime();
      const window = windows.get(key);
      if (!window || window.startedAt <= current - windowMinutes * 60_000) {
        windows.set(key, { startedAt: current, attempts: 1 });
        return 1 <= limit;
      }
      window.attempts++;
      return window.attempts <= limit;
    },
  };
}
