import { and, asc, desc, eq, gt } from "drizzle-orm";

import {
  CrmActionError,
  GUEST_NOT_FOUND_MESSAGE,
  NOTE_DELETE_MINUTES,
  NOTE_NOT_DELETABLE_MESSAGE,
  type GuestTag,
} from "@/lib/crm/rules";
import type { GuestNote, GuestProfileTag } from "@/lib/types";

import type { Database } from "./client";
import { FOREIGN_KEY_VIOLATION, violates } from "./errors";
import { guestNotes, guestProfileTags, staff } from "./schema";

const DELETE_WINDOW_MS = NOTE_DELETE_MINUTES * 60 * 1000;

/** Turns a missing profile, found by its foreign key, into a message. */
function profileGone(error: unknown, constraint: string): never {
  if (violates(error, FOREIGN_KEY_VIOLATION, constraint)) {
    throw new CrmActionError(GUEST_NOT_FOUND_MESSAGE);
  }
  throw error;
}

/**
 * Adds a staff note to a guest's profile.
 *
 * @param body - already checked with `validateNoteBody`; the
 *   `guest_notes_body_length` check backs it up.
 * @throws {CrmActionError} if the profile no longer exists.
 */
export async function addGuestNote(
  db: Database,
  {
    profileId,
    staffId,
    body,
    now = new Date(),
  }: { profileId: string; staffId: string; body: string; now?: Date },
): Promise<void> {
  try {
    await db
      .insert(guestNotes)
      .values({ profileId, staffId, body, createdAt: now });
  } catch (error) {
    profileGone(error, "guest_notes_profile_id_guest_profiles_id_fk");
  }
}

/**
 * Deletes a note, only for its own author and only within
 * {@link NOTE_DELETE_MINUTES} of adding it: one conditional `DELETE`, so
 * the check and the delete can't be split by a slow request.
 *
 * @throws {CrmActionError} if this staff member can't delete it (anyone
 *   else's note, too late, or already gone).
 */
export async function deleteGuestNote(
  db: Database,
  {
    noteId,
    staffId,
    now = new Date(),
  }: { noteId: string; staffId: string; now?: Date },
): Promise<void> {
  const deleted = await db
    .delete(guestNotes)
    .where(
      and(
        eq(guestNotes.id, noteId),
        eq(guestNotes.staffId, staffId),
        gt(guestNotes.createdAt, new Date(now.getTime() - DELETE_WINDOW_MS)),
      ),
    )
    .returning({ id: guestNotes.id });
  if (deleted.length === 0) {
    throw new CrmActionError(NOTE_NOT_DELETABLE_MESSAGE);
  }
}

/**
 * Tags a guest. Tagging them with a tag they already have changes
 * nothing, and keeps who added it first.
 *
 * @throws {CrmActionError} if the profile no longer exists.
 */
export async function addGuestTag(
  db: Database,
  {
    profileId,
    tag,
    staffId,
    now = new Date(),
  }: { profileId: string; tag: GuestTag; staffId: string; now?: Date },
): Promise<void> {
  try {
    await db
      .insert(guestProfileTags)
      .values({ profileId, tag, addedBy: staffId, addedAt: now })
      .onConflictDoNothing();
  } catch (error) {
    profileGone(error, "guest_profile_tags_profile_id_guest_profiles_id_fk");
  }
}

/** Removes a tag from a guest; nothing happens if they don't have it. */
export async function removeGuestTag(
  db: Database,
  { profileId, tag }: { profileId: string; tag: GuestTag },
): Promise<void> {
  await db
    .delete(guestProfileTags)
    .where(
      and(
        eq(guestProfileTags.profileId, profileId),
        eq(guestProfileTags.tag, tag),
      ),
    );
}

/**
 * A profile's notes, newest first, with their authors' names, and until
 * when `viewerId` (the staff member reading them) can delete each.
 */
export async function listGuestNotes(
  db: Database,
  profileId: string,
  { viewerId, now = new Date() }: { viewerId: string | null; now?: Date },
): Promise<GuestNote[]> {
  const rows = await db
    .select({
      id: guestNotes.id,
      body: guestNotes.body,
      staffId: guestNotes.staffId,
      author: staff.name,
      createdAt: guestNotes.createdAt,
    })
    .from(guestNotes)
    .leftJoin(staff, eq(staff.id, guestNotes.staffId))
    .where(eq(guestNotes.profileId, profileId))
    .orderBy(desc(guestNotes.createdAt), desc(guestNotes.id));
  return rows.map((row) => {
    const until = new Date(row.createdAt.getTime() + DELETE_WINDOW_MS);
    const deletable =
      viewerId !== null && row.staffId === viewerId && until > now;
    return {
      id: row.id,
      body: row.body,
      author: row.author,
      createdAt: row.createdAt.toISOString(),
      deletableUntil: deletable ? until.toISOString() : null,
    };
  });
}

/** A profile's tags in display order, with who added each and when. */
export async function listGuestTags(
  db: Database,
  profileId: string,
): Promise<GuestProfileTag[]> {
  const rows = await db
    .select({
      tag: guestProfileTags.tag,
      addedBy: staff.name,
      addedAt: guestProfileTags.addedAt,
    })
    .from(guestProfileTags)
    .leftJoin(staff, eq(staff.id, guestProfileTags.addedBy))
    .where(eq(guestProfileTags.profileId, profileId))
    // The enum's order is the display order.
    .orderBy(asc(guestProfileTags.tag));
  return rows.map((row) => ({
    tag: row.tag,
    addedBy: row.addedBy,
    addedAt: row.addedAt.toISOString(),
  }));
}
