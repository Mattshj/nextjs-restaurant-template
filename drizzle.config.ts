import { defineConfig } from "drizzle-kit";

// drizzle-kit doesn't load Next.js env files. Read .env.local when present;
// in CI the variables come from the environment instead.
try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local: rely on the environment.
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
  strict: true,
  verbose: true,
});
