"use server";

import { APIError } from "better-auth/api";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getGuestAuth, requireGuest } from "@/lib/accounts";
import {
  updateGuestPreferences,
  updateGuestProfile,
} from "@/lib/accounts/config";
import {
  CURRENT_PASSWORD_MISSING_MESSAGE,
  DELETE_PASSWORD_MISSING_MESSAGE,
  PASSWORD_CHANGED_MESSAGE,
  PREFERENCES_SAVED_MESSAGE,
  PROFILE_SAVED_MESSAGE,
  TOO_MANY_PASSWORD_ATTEMPTS_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
  validateGuestPreferences,
  validateGuestProfile,
  validateNewPassword,
} from "@/lib/accounts/rules";
import { getClientKey } from "@/lib/client-key";
import { getDb } from "@/lib/db";
import { getGuestSignInRateLimiter } from "@/lib/services";

import { field } from "./form-data";

/*
 * A signed-in guest's account settings. Each action checks the session
 * itself and acts only on that guest: no id ever comes from the browser.
 * Checking a password counts towards the guest sign-in limit, so these
 * forms can't be used to guess one.
 */

/** What the details form shows after saving. */
export type ProfileState = {
  status: "idle" | "error" | "saved";
  message: string | null;
  /** As typed, so they don't have to be typed again. */
  name: string;
  phone: string;
};

/** What the change-password form shows after an attempt. */
export type ChangePasswordState = {
  status: "idle" | "error" | "saved";
  message: string | null;
};

/** What the delete-account form shows after a failed attempt. */
export type DeleteAccountState = { message: string | null };

/** Whether this client may check another password. */
async function mayCheckPassword(): Promise<boolean> {
  return getGuestSignInRateLimiter().consume(await getClientKey());
}

/** Saves the guest's name and phone. Their email can't be changed. */
export async function updateProfileAction(
  _previous: ProfileState,
  formData: FormData,
): Promise<ProfileState> {
  const guest = await requireGuest();
  const typed = {
    name: field(formData, "name").trim(),
    phone: field(formData, "phone").trim(),
  };
  const checked = validateGuestProfile(typed);
  if (checked.error !== undefined) {
    return { status: "error", message: checked.error, ...typed };
  }
  await updateGuestProfile(getDb(), guest.id, checked.profile);
  // The header and account pages show the name: read it again.
  refresh();
  return { status: "saved", message: PROFILE_SAVED_MESSAGE, ...typed };
}

/**
 * Changes the guest's password, given the current one, and signs them
 * out everywhere else; this browser gets a new session. A wrong current
 * password gets one message.
 */
export async function changePasswordAction(
  _previous: ChangePasswordState,
  formData: FormData,
): Promise<ChangePasswordState> {
  await requireGuest();
  const currentPassword = field(formData, "currentPassword");
  const newPassword = field(formData, "newPassword");
  if (!currentPassword) {
    return { status: "error", message: CURRENT_PASSWORD_MISSING_MESSAGE };
  }
  const problem = validateNewPassword(
    newPassword,
    field(formData, "confirmPassword"),
  );
  if (problem) return { status: "error", message: problem };
  if (!(await mayCheckPassword())) {
    return { status: "error", message: TOO_MANY_PASSWORD_ATTEMPTS_MESSAGE };
  }

  try {
    await getGuestAuth().api.changePassword({
      body: { currentPassword, newPassword, revokeOtherSessions: true },
      headers: await headers(),
    });
  } catch (error) {
    if (error instanceof APIError && error.statusCode < 500) {
      return { status: "error", message: WRONG_PASSWORD_MESSAGE };
    }
    throw error;
  }
  return { status: "saved", message: PASSWORD_CHANGED_MESSAGE };
}

/** Ends every one of the guest's sessions, this one included. */
export async function signOutEverywhereAction(): Promise<void> {
  await requireGuest();
  await getGuestAuth().api.revokeSessions({ headers: await headers() });
  redirect("/");
}

/**
 * Deletes the guest's account, given their password: the guest, their
 * sessions and their credentials. Bookings made with their email stay,
 * and can still be managed with the reference and email.
 */
export async function deleteAccountAction(
  _previous: DeleteAccountState,
  formData: FormData,
): Promise<DeleteAccountState> {
  await requireGuest();
  const password = field(formData, "password");
  // Never without a password: Better Auth would then delete on a recent
  // session alone.
  if (!password) return { message: DELETE_PASSWORD_MISSING_MESSAGE };
  if (!(await mayCheckPassword())) {
    return { message: TOO_MANY_PASSWORD_ATTEMPTS_MESSAGE };
  }

  try {
    await getGuestAuth().api.deleteUser({
      body: { password },
      headers: await headers(),
    });
  } catch (error) {
    if (error instanceof APIError && error.statusCode < 500) {
      return { message: WRONG_PASSWORD_MESSAGE };
    }
    throw error;
  }
  redirect("/");
}

/** What the preferences form shows after saving. */
export type PreferencesState = {
  status: "idle" | "error" | "saved";
  message: string | null;
};

/**
 * Saves the guest's preferences: reminder emails, and the party size and
 * location the booking form starts at.
 */
export async function updatePreferencesAction(
  _previous: PreferencesState,
  formData: FormData,
): Promise<PreferencesState> {
  const guest = await requireGuest();
  const checked = validateGuestPreferences({
    reminderEmails: field(formData, "reminderEmails"),
    defaultPartySize: field(formData, "defaultPartySize"),
    favouriteLocationId: field(formData, "favouriteLocationId"),
  });
  if (checked.error !== undefined) {
    return { status: "error", message: checked.error };
  }
  await updateGuestPreferences(getDb(), guest.id, checked.preferences);
  // The settings page and the booking form read them: read them again.
  refresh();
  return { status: "saved", message: PREFERENCES_SAVED_MESSAGE };
}
