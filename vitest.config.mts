import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Resolve the `@/*` alias from tsconfig.json natively (Vite 8+).
    tsconfigPaths: true,
    alias: {
      // Next.js resolves "server-only" itself; outside Next it would throw.
      // Components under test import Server Actions, so stub it here.
      "server-only": fileURLToPath(
        new URL("./tests/stubs/server-only.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    // Only `*.test.*` files are unit tests; `*.spec.ts` files in `e2e/` belong to Playwright.
    include: ["**/*.test.{ts,tsx}"],
    // Integration tests need a database; they run via vitest.integration.config.mts.
    exclude: [
      "node_modules/**",
      ".next/**",
      "e2e/**",
      "**/*.integration.test.ts",
    ],
  },
});
