import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vitest/config";

/**
 * Imports images the way Next.js does: as an object with the size and a
 * blur placeholder (`StaticImageData`), not Vite's bare URL, so
 * `next/image` with `placeholder="blur"` renders in tests.
 */
function staticImageData(): Plugin {
  return {
    name: "static-image-data",
    enforce: "pre",
    load(id) {
      if (!/.(jpe?g|png|webp|avif)$/.test(id)) return null;
      const src = JSON.stringify(`/${id.split("/").slice(-3).join("/")}`);
      return `export default { src: ${src}, width: 1536, height: 1024, blurDataURL: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" };`;
    },
  };
}

export default defineConfig({
  plugins: [react(), staticImageData()],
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
