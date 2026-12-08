import {
  STAFF_ROLES,
  staff,
  staffAccounts,
  type StaffRole,
} from "@/lib/db/schema";
import type { Database } from "@/lib/db/client";
import { UNIQUE_VIOLATION, violates } from "@/lib/db/errors";

import type { StaffAuth } from "./config";
import { STAFF_PASSWORD_MAX, STAFF_PASSWORD_MIN } from "./rules";

export type NewStaffMember = {
  name: string;
  email: string;
  role: StaffRole;
  password: string;
};

/** A signed-in member of staff, as the app sees them. */
export type StaffMember = {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
};

/**
 * Checks a new staff member's details.
 *
 * @returns the details, trimmed and with the email in lower case.
 * @throws {Error} describing the first problem.
 */
export function parseNewStaffMember(input: NewStaffMember): NewStaffMember {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name) throw new Error("A name is required.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("A valid email is required.");
  }
  if (!STAFF_ROLES.includes(input.role)) {
    throw new Error(`The role must be one of: ${STAFF_ROLES.join(", ")}.`);
  }
  const { password } = input;
  if (
    password.length < STAFF_PASSWORD_MIN ||
    password.length > STAFF_PASSWORD_MAX
  ) {
    throw new Error(
      `The password must be ${STAFF_PASSWORD_MIN}–${STAFF_PASSWORD_MAX} characters.`,
    );
  }
  return { name, email, role: input.role, password };
}

/**
 * Creates a staff account that can sign in with email and password. The
 * staff row and its credential are written in one transaction; the
 * password is hashed by Better Auth, so sign-in can verify it.
 *
 * @throws {Error} if the details are invalid or the email already has an
 *   account.
 */
export async function createStaffMember(
  db: Database,
  auth: StaffAuth,
  input: NewStaffMember,
): Promise<StaffMember> {
  const { name, email, role, password } = parseNewStaffMember(input);
  const hash = await (await auth.$context).password.hash(password);

  try {
    return await db.transaction(async (tx) => {
      const [member] = await tx
        .insert(staff)
        .values({ name, email, role, emailVerified: true })
        .returning({
          id: staff.id,
          name: staff.name,
          email: staff.email,
          role: staff.role,
        });
      // Better Auth's credential accounts use the user id as account id.
      await tx.insert(staffAccounts).values({
        userId: member.id,
        accountId: member.id,
        providerId: "credential",
        password: hash,
      });
      return member;
    });
  } catch (error) {
    if (violates(error, UNIQUE_VIOLATION, "staff_email_unique")) {
      throw new Error(`${email} already has a staff account.`);
    }
    throw error;
  }
}
