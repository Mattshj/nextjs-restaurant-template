import "server-only";

import { requireStaff } from "@/lib/auth";
import { parseReference } from "@/lib/booking";
import { getDb } from "@/lib/db";
import { findProfileIdByReference, listGuests } from "@/lib/db/guest-directory";
import {
  addGuestNote,
  addGuestTag,
  deleteGuestNote,
  removeGuestTag,
} from "@/lib/db/guest-notes";
import { findGuestProfile } from "@/lib/db/guest-profiles";
import type { GuestListing, GuestProfile } from "@/lib/types";

import {
  CrmActionError,
  formatGuestCursor,
  GUEST_NOT_FOUND_MESSAGE,
  NOTE_NOT_DELETABLE_MESSAGE,
  parseCrmId,
  parseGuestCursor,
  parseGuestQuery,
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

/** What a directory search found. */
export type GuestSearch =
  /** The search was a booking reference: go straight to its guest. */
  | { kind: "reference"; profileId: string }
  | {
      kind: "list";
      /** The search as it was used: trimmed, empty for every guest. */
      query: string;
      guests: GuestListing[];
      /** Whether this page started from a cursor (isn't the first). */
      paged: boolean;
      /** The next page's `?cursor=`, or `null` on the last page. */
      next: string | null;
    };

/**
 * A page of the staff guest directory, or, on the first page of a search
 * that is a booking reference (with or without `HW-`), that booking's
 * guest.
 *
 * @param params - the page's `?q=` and `?cursor=`. A cursor that
 *   isn't one means the first page.
 */
export async function searchGuests(params: {
  q?: unknown;
  cursor?: unknown;
}): Promise<GuestSearch> {
  await requireStaff();
  const db = getDb();
  const query = parseGuestQuery(params.q);
  const after = parseGuestCursor(params.cursor);

  const reference = !after && query ? parseReference(query) : null;
  if (reference) {
    const profileId = await findProfileIdByReference(db, reference);
    if (profileId) return { kind: "reference", profileId };
  }

  const { guests, next } = await listGuests(db, { query, after });
  return {
    kind: "list",
    query,
    guests,
    paged: after !== null,
    next: next ? formatGuestCursor(next) : null,
  };
}
