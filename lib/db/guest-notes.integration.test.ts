import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  CrmActionError,
  GUEST_NOT_FOUND_MESSAGE,
  NOTE_NOT_DELETABLE_MESSAGE,
} from "@/lib/crm/rules";
import { connectTestDb, truncateAll } from "@/tests/integration/db";

import { violates } from "./errors";
import {
  addGuestNote,
  addGuestTag,
  deleteGuestNote,
  listGuestNotes,
  listGuestTags,
  removeGuestTag,
} from "./guest-notes";
import { findGuestProfile } from "./guest-profiles";
import { guestNotes, guestProfiles, guestProfileTags, staff } from "./schema";

const { db, close } = connectTestDb();

const CHECK_VIOLATION = "23514";
const NOW = new Date("2026-12-04T19:00:00Z");
const minutesAfter = (minutes: number) =>
  new Date(NOW.getTime() + minutes * 60 * 1000);

let profileId: string;
let sam: string;
let kim: string;

/** The error a call rejects with. */
async function failureOf(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    return error;
  }
  throw new Error("Expected the call to fail.");
}

beforeAll(async () => {
  await truncateAll(db);
});

beforeEach(async () => {
  await db.delete(guestProfiles);
  await db.delete(staff);
  [{ id: profileId }] = await db
    .insert(guestProfiles)
    .values({ email: "alex@example.com" })
    .returning({ id: guestProfiles.id });
  [{ id: sam }, { id: kim }] = await db
    .insert(staff)
    .values([
      { name: "Sam Host", email: "sam@example.com" },
      { name: "Kim Lead", email: "kim@example.com", role: "manager" },
    ])
    .returning({ id: staff.id });
});

afterAll(async () => {
  await close();
});

describe("guest_notes", () => {
  it.each([
    ["a blank note", "   \n "],
    ["a note over 1000 characters", "a".repeat(1001)],
  ])("refuses %s", async (_, body) => {
    await expect(
      db.insert(guestNotes).values({ profileId, staffId: sam, body }),
    ).rejects.toSatisfy((error) =>
      violates(error, CHECK_VIOLATION, "guest_notes_body_length"),
    );
  });

  it("go with their profile, and keep their text when the author leaves", async () => {
    await addGuestNote(db, { profileId, staffId: sam, body: "Birthday" });

    await db.delete(staff).where(eq(staff.id, sam));
    expect(
      await listGuestNotes(db, profileId, { viewerId: null, now: NOW }),
    ).toMatchObject([{ body: "Birthday", author: null }]);

    await db.delete(guestProfiles).where(eq(guestProfiles.id, profileId));
    expect(await db.$count(guestNotes)).toBe(0);
  });

  it("can't be added to a profile that no longer exists", async () => {
    const error = await failureOf(
      addGuestNote(db, {
        profileId: crypto.randomUUID(),
        staffId: sam,
        body: "Birthday",
      }),
    );

    expect(error).toEqual(new CrmActionError(GUEST_NOT_FOUND_MESSAGE));
  });

  it("are listed newest first, deletable only by their author for 15 minutes", async () => {
    await addGuestNote(db, {
      profileId,
      staffId: sam,
      body: "First",
      now: NOW,
    });
    await addGuestNote(db, {
      profileId,
      staffId: kim,
      body: "Second",
      now: minutesAfter(1),
    });

    const asSam = await listGuestNotes(db, profileId, {
      viewerId: sam,
      now: minutesAfter(5),
    });
    expect(asSam).toEqual([
      {
        id: expect.any(String),
        body: "Second",
        author: "Kim Lead",
        createdAt: minutesAfter(1).toISOString(),
        deletableUntil: null,
      },
      {
        id: expect.any(String),
        body: "First",
        author: "Sam Host",
        createdAt: NOW.toISOString(),
        deletableUntil: minutesAfter(15).toISOString(),
      },
    ]);
    expect(
      (
        await listGuestNotes(db, profileId, {
          viewerId: sam,
          now: minutesAfter(15),
        })
      ).map((note) => note.deletableUntil),
    ).toEqual([null, null]);
  });
});

describe("deleteGuestNote", () => {
  async function samsNote() {
    await addGuestNote(db, {
      profileId,
      staffId: sam,
      body: "A slip",
      now: NOW,
    });
    const [{ id }] = await db.select({ id: guestNotes.id }).from(guestNotes);
    return id;
  }

  it("lets the author delete their note within 15 minutes", async () => {
    const noteId = await samsNote();

    await deleteGuestNote(db, {
      noteId,
      staffId: sam,
      now: minutesAfter(14),
    });

    expect(await db.$count(guestNotes)).toBe(0);
  });

  it.each([
    ["someone else", () => kim, 1],
    ["the author, after 15 minutes", () => sam, 15],
  ])("refuses %s, keeping the note", async (_, who, minutes) => {
    const noteId = await samsNote();

    const error = await failureOf(
      deleteGuestNote(db, {
        noteId,
        staffId: who(),
        now: minutesAfter(minutes),
      }),
    );

    expect(error).toEqual(new CrmActionError(NOTE_NOT_DELETABLE_MESSAGE));
    expect(await db.$count(guestNotes)).toBe(1);
  });

  it("refuses a note that's already gone", async () => {
    const noteId = await samsNote();
    await deleteGuestNote(db, { noteId, staffId: sam, now: NOW });

    await expect(
      deleteGuestNote(db, { noteId, staffId: sam, now: NOW }),
    ).rejects.toEqual(new CrmActionError(NOTE_NOT_DELETABLE_MESSAGE));
  });
});

describe("guest tags", () => {
  it("keep one of each tag when two staff add it at once, and who was first", async () => {
    await addGuestTag(db, {
      profileId,
      tag: "vip",
      staffId: sam,
      now: NOW,
    });
    await Promise.all(
      [sam, kim, kim, sam].map((staffId) =>
        addGuestTag(db, {
          profileId,
          tag: "vip",
          staffId,
          now: minutesAfter(1),
        }),
      ),
    );

    expect(await listGuestTags(db, profileId)).toEqual([
      { tag: "vip", addedBy: "Sam Host", addedAt: NOW.toISOString() },
    ]);
  });

  it("are listed in display order, and removed one at a time", async () => {
    for (const tag of ["do_not_book", "vip", "allergy"] as const) {
      await addGuestTag(db, { profileId, tag, staffId: kim, now: NOW });
    }
    await removeGuestTag(db, { profileId, tag: "vip" });
    // Removing one they don't have changes nothing.
    await removeGuestTag(db, { profileId, tag: "regular" });

    expect((await listGuestTags(db, profileId)).map((tag) => tag.tag)).toEqual([
      "allergy",
      "do_not_book",
    ]);
  });

  it("go with their profile", async () => {
    await addGuestTag(db, { profileId, tag: "vip", staffId: sam });

    await db.delete(guestProfiles).where(eq(guestProfiles.id, profileId));

    expect(await db.$count(guestProfileTags)).toBe(0);
  });

  it("can't be added to a profile that no longer exists", async () => {
    const error = await failureOf(
      addGuestTag(db, {
        profileId: crypto.randomUUID(),
        tag: "vip",
        staffId: sam,
      }),
    );

    expect(error).toEqual(new CrmActionError(GUEST_NOT_FOUND_MESSAGE));
  });
});

describe("findGuestProfile", () => {
  it("includes the tags and notes, for the staff member reading it", async () => {
    await addGuestTag(db, { profileId, tag: "allergy", staffId: kim });
    await addGuestNote(db, {
      profileId,
      staffId: sam,
      body: "Shellfish allergy",
      now: NOW,
    });

    const profile = await findGuestProfile(db, profileId, {
      now: minutesAfter(2),
      viewerId: sam,
    });

    expect(profile?.tags).toMatchObject([
      { tag: "allergy", addedBy: "Kim Lead" },
    ]);
    expect(profile?.notes).toMatchObject([
      {
        body: "Shellfish allergy",
        author: "Sam Host",
        deletableUntil: minutesAfter(15).toISOString(),
      },
    ]);
  });
});
