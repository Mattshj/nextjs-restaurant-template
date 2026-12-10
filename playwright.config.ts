import { defineConfig, devices } from "@playwright/test";

const port = 3200;

/**
 * End-to-end tests run against a production build, so they exercise the same
 * output that gets deployed (including Cache Components prerendering).
 * Run `pnpm build` first; `pnpm test:e2e` then starts `next start` itself.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "tablet",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 768, height: 1024 },
      },
    },
    {
      name: "mobile",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 375, height: 812 },
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `pnpm start --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    // Smoke tests use the in-memory availability mock, so they need no
    // database and never leave holds in one. Integration tests cover the
    // PostgreSQL service. Staff sign-in and guest account tests need
    // DATABASE_URL, and staff tests a staff account (see e2e/staff.spec.ts
    // and e2e/account.spec.ts), which CI provides.
    env: { BOOKING_SERVICE: "mock" },
  },
});
