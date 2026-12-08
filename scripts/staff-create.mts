/**
 * Creates a staff account in the database in DATABASE_URL. There is no
 * public sign-up: this is how hosts and managers get an account.
 *
 * Usage:
 *   STAFF_PASSWORD='…' pnpm staff:create --name "Sam Host" --email sam@example.com --role host
 *
 * The password comes from the STAFF_PASSWORD environment variable rather
 * than an argument, so it doesn't end up in shell history or process lists.
 */
import { parseArgs } from "node:util";

import { createStaffAuth } from "@/lib/auth/config";
import { createStaffMember } from "@/lib/auth/staff-accounts";
import { createDb, getDatabaseUrl } from "@/lib/db/client";
import type { StaffRole } from "@/lib/db/schema";

const { values } = parseArgs({
  options: {
    name: { type: "string" },
    email: { type: "string" },
    role: { type: "string", default: "host" },
  },
});

const password = process.env.STAFF_PASSWORD;
if (!values.name || !values.email || !password) {
  console.error(
    'Usage: STAFF_PASSWORD=… pnpm staff:create --name "Name" --email you@example.com [--role host|manager]',
  );
  process.exit(1);
}

const { db, close } = createDb(getDatabaseUrl());

try {
  // Hashing needs no base URL or secret; these only satisfy the factory.
  const auth = createStaffAuth(db, {
    baseURL: "http://localhost",
    secret: "staff-create-script-only-hashes-passwords",
  });
  const member = await createStaffMember(db, auth, {
    name: values.name,
    email: values.email,
    role: values.role as StaffRole,
    password,
  });
  console.log(`Created ${member.role} ${member.name} <${member.email}>.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await close();
}
