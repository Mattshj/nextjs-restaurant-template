"use client";

import { format } from "date-fns";
import { useActionState, useId } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { GUEST_TAG_LABELS, GUEST_TAGS, NOTE_MAX } from "@/lib/crm/rules";
import type { GuestNote, GuestProfileTag } from "@/lib/types";

import {
  addNoteAction,
  deleteNoteAction,
  setTagAction,
  type CrmFormState,
} from "./actions";

type FormAction = (
  previous: CrmFormState,
  formData: FormData,
) => Promise<CrmFormState>;

const idle: CrmFormState = { message: null };

/** Why the last attempt failed, read out as it appears. */
function Failure({ id, message }: { id: string; message: string | null }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm font-semibold">
      {message}
    </p>
  );
}

/** When a note or tag was added, e.g. "4 Dec 2026, 7:05 pm". */
function formatWhen(at: string): string {
  return format(new Date(at), "d MMM yyyy, h:mm aaa");
}

type GuestTagsProps = {
  profileId: string;
  tags: GuestProfileTag[];
  /** Adds or removes a tag: the Server Action by default; tests inject one. */
  action?: FormAction;
};

/**
 * A guest's tags as toggle buttons (pressed when the guest has the tag),
 * then who added each. Each button is its own small form, so tagging
 * works before the page has hydrated.
 */
export function GuestTags({
  profileId,
  tags,
  action = setTagAction,
}: GuestTagsProps) {
  const [state, formAction, pending] = useActionState(action, idle);
  const failure = useId();
  const has = new Map(tags.map((tag) => [tag.tag, tag]));

  return (
    <div className="flex flex-col gap-4">
      <ul
        aria-label="Tags"
        aria-describedby={state.message ? failure : undefined}
        className="flex flex-wrap gap-2"
      >
        {GUEST_TAGS.map((tag) => {
          const on = has.has(tag);
          return (
            <li key={tag}>
              <form action={formAction}>
                <input type="hidden" name="profileId" value={profileId} />
                <input type="hidden" name="tag" value={tag} />
                <input type="hidden" name="on" value={String(!on)} />
                <Button
                  type="submit"
                  size="sm"
                  variant={on ? "primary" : "outline"}
                  aria-pressed={on}
                  disabled={pending}
                >
                  {GUEST_TAG_LABELS[tag]}
                </Button>
              </form>
            </li>
          );
        })}
      </ul>
      <Failure id={failure} message={state.message} />
      {tags.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
          {tags.map((tag) => (
            <li key={tag.tag}>
              {GUEST_TAG_LABELS[tag.tag]}: added{" "}
              {tag.addedBy ? `by ${tag.addedBy} ` : ""}
              <time dateTime={tag.addedAt}>{formatWhen(tag.addedAt)}</time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The tags a guest has, as badges, e.g. beside their name. */
export function TagBadges({ tags }: { tags: GuestProfileTag[] }) {
  if (tags.length === 0) return null;
  return (
    <ul aria-label="Tags" className="flex flex-wrap gap-2">
      {tags.map((tag) => (
        <li key={tag.tag}>
          <Badge variant="default" size="sm">
            {GUEST_TAG_LABELS[tag.tag]}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

type GuestNotesProps = {
  profileId: string;
  notes: GuestNote[];
  /** Server Actions by default; tests inject their own. */
  addAction?: FormAction;
  deleteAction?: FormAction;
};

/**
 * Staff notes on a guest: a form to add one, then every note, newest
 * first, with who wrote it and when. A note's author can delete it for a
 * few minutes after adding it (`NOTE_DELETE_MINUTES`), to fix a slip;
 * after that, notes are kept.
 */
export function GuestNotes({
  profileId,
  notes,
  addAction = addNoteAction,
  deleteAction = deleteNoteAction,
}: GuestNotesProps) {
  const [state, formAction, pending] = useActionState(addAction, idle);
  const [deleted, deleteFormAction, deleting] = useActionState(
    deleteAction,
    idle,
  );
  const ids = { note: useId(), hint: useId(), failure: useId(), gone: useId() };

  return (
    <div className="flex flex-col gap-6">
      <form action={formAction} className="flex flex-col gap-3">
        <input type="hidden" name="profileId" value={profileId} />
        <label htmlFor={ids.note} className="font-semibold">
          Add a note
        </label>
        <p id={ids.hint} className="text-sm text-muted-foreground">
          Seen by staff only, never by the guest. Up to {NOTE_MAX} characters.
        </p>
        <Textarea
          id={ids.note}
          name="body"
          rows={3}
          maxLength={NOTE_MAX}
          required
          defaultValue={state.body ?? ""}
          aria-describedby={
            state.message ? `${ids.hint} ${ids.failure}` : ids.hint
          }
          className="border border-muted-foreground bg-card"
        />
        <Failure id={ids.failure} message={state.message} />
        <Button
          type="submit"
          disabled={pending}
          className="w-full font-bold sm:w-auto sm:self-start"
        >
          {pending ? "Adding…" : "Add note"}
        </Button>
      </form>

      <Failure id={ids.gone} message={deleted.message} />
      {notes.length === 0 ? (
        <p className="text-muted-foreground">No notes yet.</p>
      ) : (
        <ol aria-label="Notes" className="flex flex-col gap-4">
          {notes.map((note) => (
            <li
              key={note.id}
              className="flex flex-col gap-2 rounded-card bg-card p-5"
            >
              <p className="break-words whitespace-pre-line">{note.body}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                <p>
                  {note.author ?? "A former member of staff"},{" "}
                  <time dateTime={note.createdAt}>
                    {formatWhen(note.createdAt)}
                  </time>
                </p>
                {note.deletableUntil && (
                  <form action={deleteFormAction}>
                    <input type="hidden" name="noteId" value={note.id} />
                    <Button
                      type="submit"
                      size="sm"
                      variant="ghost"
                      disabled={deleting}
                      aria-label={`Delete your note from ${formatWhen(note.createdAt)}`}
                    >
                      Delete
                    </Button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
