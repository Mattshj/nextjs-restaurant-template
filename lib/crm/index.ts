import "server-only";

import { requireStaff } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  addGuestNote,
  addGuestTag,
  deleteGuestNote,
  removeGuestTag,
} from "@/lib/db/guest-notes";
import { findGuestProfile } from "@/lib/db/guest-profiles";
import type { GuestProfile } from "@/lib/types";

import {
  CrmActionError,
  GUEST_NOT_FOUND_MESSAGE,
  NOTE_NOT_DELETABLE_MESSAGE,
  parseCrmId,
  parseGuestTag,
  validateNoteBody,
} from "./rules";

/*
 * The staff data access layer for the CRM. Each function checks the
 * session itself before it reads or changes anything, whoever calls it,
 * and takes untrusted input: it comes from the page's URL or a form.
 */

/**
 * A guest's profile, for the staff profile page.
 *
 * @param id - from the page's URL.
 * @returns `null` if it isn't a profile's id.
 */
export async function getGuestProfile(
  id: unknown,
): Promise<GuestProfile | null> {
  const member = await requireStaff();
  const profileId = parseCrmId(id);
  if (!profileId) return null;
  return findGuestProfile(getDb(), profileId, { viewerId: member.id });
}

/** The profile id from a form, or a message to reload: the page is stale. */
function profileIdFrom(value: unknown): string {
  const id = parseCrmId(value);
  if (!id) throw new CrmActionError(GUEST_NOT_FOUND_MESSAGE);
  return id;
}

/**
 * Adds a note to a guest's profile, as the signed-in staff member.
 *
 * @throws {CrmActionError} if the note is empty or too long, or the
 *   profile is gone.
 */
export async function addNote(input: {
  profileId: unknown;
  body: unknown;
}): Promise<void> {
  const member = await requireStaff();
  const profileId = profileIdFrom(input.profileId);
  const checked = validateNoteBody(input.body);
  if (checked.error !== undefined) throw new CrmActionError(checked.error);
  await addGuestNote(getDb(), {
    profileId,
    staffId: member.id,
    body: checked.body,
  });
}

/**
 * Deletes one of the signed-in staff member's own recent notes.
 *
 * @throws {CrmActionError} if they can't.
 */
export async function deleteNote(input: { noteId: unknown }): Promise<void> {
  const member = await requireStaff();
  const noteId = parseCrmId(input.noteId);
  if (!noteId) throw new CrmActionError(NOTE_NOT_DELETABLE_MESSAGE);
  await deleteGuestNote(getDb(), { noteId, staffId: member.id });
}

/**
 * Adds a tag to a guest, or removes it.
 *
 * @throws {CrmActionError} if the profile is gone, or the tag isn't one.
 */
export async function setTag(input: {
  profileId: unknown;
  tag: unknown;
  on: boolean;
}): Promise<void> {
  const member = await requireStaff();
  const profileId = profileIdFrom(input.profileId);
  const tag = parseGuestTag(input.tag);
  if (!tag) throw new CrmActionError(GUEST_NOT_FOUND_MESSAGE);
  const db = getDb();
  if (input.on) {
    await addGuestTag(db, { profileId, tag, staffId: member.id });
  } else {
    await removeGuestTag(db, { profileId, tag });
  }
}
