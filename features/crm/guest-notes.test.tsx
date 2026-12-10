import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { NOTE_TOO_LONG_MESSAGE } from "@/lib/crm/rules";
import type { GuestNote } from "@/lib/types";

import type { CrmFormState } from "./actions";
import { GuestNotes, GuestTags, TagBadges } from "./guest-notes";

// The forms import the Server Actions module; its server-only imports
// aren't needed when each test injects the action.
vi.mock("./actions", () => ({
  addNoteAction: vi.fn(),
  deleteNoteAction: vi.fn(),
  setTagAction: vi.fn(),
}));

const PROFILE = "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60";

/** An action that records what each submission posted. */
function recording(result: CrmFormState = { message: null, body: "" }) {
  const posts: Record<string, FormDataEntryValue>[] = [];
  const action = vi.fn(async (_: CrmFormState, data: FormData) => {
    posts.push(Object.fromEntries(data));
    return result;
  });
  return { action, posts };
}

function note(overrides: Partial<GuestNote> = {}): GuestNote {
  return {
    id: crypto.randomUUID(),
    body: "Prefers the window table.",
    author: "Sam Host",
    createdAt: "2026-12-04T19:05:00.000Z",
    deletableUntil: null,
    ...overrides,
  };
}

describe("GuestTags", () => {
  it("shows which tags the guest has, and who added them", () => {
    render(
      <GuestTags
        profileId={PROFILE}
        tags={[
          { tag: "vip", addedBy: "Sam Host", addedAt: "2026-12-04T19:05:00Z" },
          { tag: "allergy", addedBy: null, addedAt: "2026-12-01T19:05:00Z" },
        ]}
        action={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "VIP" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Allergy" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Regular" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    const added = screen
      .getAllByRole("listitem")
      .map((item) => item.textContent)
      .filter((text) => text?.includes(": added"));
    expect(added).toEqual([
      expect.stringMatching(/^VIP: added by Sam Host \d/),
      expect.stringMatching(/^Allergy: added \d/),
    ]);
  });

  it("adds a tag the guest doesn't have, and removes one they do", async () => {
    const { action, posts } = recording();
    const user = userEvent.setup();
    render(
      <GuestTags
        profileId={PROFILE}
        tags={[{ tag: "vip", addedBy: null, addedAt: "2026-12-04T19:05:00Z" }]}
        action={action}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Do not book" }));
    await user.click(screen.getByRole("button", { name: "VIP" }));

    expect(posts).toEqual([
      { profileId: PROFILE, tag: "do_not_book", on: "true" },
      { profileId: PROFILE, tag: "vip", on: "false" },
    ]);
  });

  it("says why a change failed", async () => {
    const { action } = recording({
      message: "That guest's profile no longer exists. Reload the page.",
    });
    const user = userEvent.setup();
    render(<GuestTags profileId={PROFILE} tags={[]} action={action} />);

    await user.click(screen.getByRole("button", { name: "VIP" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That guest's profile no longer exists.",
    );
  });
});

describe("TagBadges", () => {
  it("lists the tags, or nothing", () => {
    const { rerender } = render(<TagBadges tags={[]} />);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();

    rerender(
      <TagBadges
        tags={[
          {
            tag: "do_not_book",
            addedBy: null,
            addedAt: "2026-12-04T19:05:00Z",
          },
        ]}
      />,
    );
    expect(
      within(screen.getByRole("list", { name: "Tags" })).getByText(
        "Do not book",
      ),
    ).toBeInTheDocument();
  });
});

describe("GuestNotes", () => {
  it("adds a note to the profile", async () => {
    const { action, posts } = recording();
    const user = userEvent.setup();
    render(
      <GuestNotes
        profileId={PROFILE}
        notes={[]}
        addAction={action}
        deleteAction={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Add a note")).toHaveAccessibleDescription(
      "Seen by staff only, never by the guest. Up to 1000 characters.",
    );
    expect(screen.getByText("No notes yet.")).toBeInTheDocument();
    await user.type(
      screen.getByLabelText("Add a note"),
      "Celebrating a birthday",
    );
    await user.click(screen.getByRole("button", { name: "Add note" }));

    expect(posts).toEqual([
      { profileId: PROFILE, body: "Celebrating a birthday" },
    ]);
  });

  it("keeps the note and says why when it can't be added", async () => {
    const { action } = recording({
      message: NOTE_TOO_LONG_MESSAGE,
      body: "Too long",
    });
    const user = userEvent.setup();
    render(
      <GuestNotes
        profileId={PROFILE}
        notes={[]}
        addAction={action}
        deleteAction={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText("Add a note"), "Too long");
    await user.click(screen.getByRole("button", { name: "Add note" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      NOTE_TOO_LONG_MESSAGE,
    );
    expect(screen.getByLabelText("Add a note")).toHaveValue("Too long");
  });

  it("lists notes with who wrote them, and lets an author delete a recent one", async () => {
    const { action, posts } = recording();
    const mine = note({
      body: "Mine, just now.",
      deletableUntil: "2026-12-04T19:20:00.000Z",
    });
    const user = userEvent.setup();
    render(
      <GuestNotes
        profileId={PROFILE}
        notes={[mine, note({ author: null, body: "From someone who left." })]}
        addAction={vi.fn()}
        deleteAction={action}
      />,
    );

    const [first, second] = within(
      screen.getByRole("list", { name: "Notes" }),
    ).getAllByRole("listitem");
    expect(first).toHaveTextContent("Mine, just now.");
    expect(first).toHaveTextContent("Sam Host,");
    expect(second).toHaveTextContent("A former member of staff,");
    expect(
      within(second).queryByRole("button", { name: /Delete/ }),
    ).not.toBeInTheDocument();

    await user.click(
      within(first).getByRole("button", { name: /^Delete your note from / }),
    );
    expect(posts).toEqual([{ noteId: mine.id }]);
  });
});
