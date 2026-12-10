"use server";

import { refresh } from "next/cache";

import { addNote, deleteNote, setTag } from "@/lib/crm";
import { CrmActionError } from "@/lib/crm/rules";

/** What a CRM form shows after it is sent. */
export type CrmFormState = {
  /** Why it failed; `null` if it worked, or before it was sent. */
  message: string | null;
  /** What was typed, kept after a failure and cleared after a success. */
  body?: string;
};

/**
 * Runs a CRM change, refreshes the profile, and returns its expected
 * failures as a message. Anything else (e.g. a lost database connection)
 * is thrown, so its details never reach the browser.
 */
async function run(
  change: () => Promise<void>,
  typed?: string,
): Promise<CrmFormState> {
  try {
    await change();
  } catch (error) {
    if (!(error instanceof CrmActionError)) throw error;
    return { message: error.message, body: typed };
  }
  refresh();
  return { message: null, body: "" };
}

/** Adds the note in `body` to the profile in `profileId`. */
export async function addNoteAction(
  _previous: CrmFormState,
  formData: FormData,
): Promise<CrmFormState> {
  const body = formData.get("body");
  return run(
    () => addNote({ profileId: formData.get("profileId"), body }),
    typeof body === "string" ? body : "",
  );
}

/** Deletes the signed-in staff member's own note in `noteId`. */
export async function deleteNoteAction(
  _previous: CrmFormState,
  formData: FormData,
): Promise<CrmFormState> {
  return run(() => deleteNote({ noteId: formData.get("noteId") }));
}

/**
 * Adds or removes the tag in `tag` on the profile in `profileId`: `on`
 * is `"true"` to add it.
 */
export async function setTagAction(
  _previous: CrmFormState,
  formData: FormData,
): Promise<CrmFormState> {
  return run(() =>
    setTag({
      profileId: formData.get("profileId"),
      tag: formData.get("tag"),
      on: formData.get("on") === "true",
    }),
  );
}
