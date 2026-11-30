import { defineConfig } from "vitest/config";

// Integration tests talk to a real PostgreSQL database (TEST_DATABASE_URL).
// Load .env.local here, in the main process, so test workers inherit it; in CI
// the variable comes from the environment.
try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local: rely on the environment.
}

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: ["**/*.integration.test.ts"],
    exclude: ["node_modules/**", ".next/**", "e2e/**"],
    globalSetup: ["./tests/integration/global-setup.ts"],
    // Every file shares one database, so run them one at a time.
    fileParallelism: false,
  },
});
