import { beforeEach, describe, expect, it, vi } from "vitest";

import { CrmActionError, NOTE_EMPTY_MESSAGE } from "@/lib/crm/rules";

import { addNoteAction, deleteNoteAction, setTagAction } from "./actions";

const crm = {
  addNote: vi.fn(),
  deleteNote: vi.fn(),
  setTag: vi.fn(),
};
vi.mock("@/lib/crm", () => ({
  addNote: (...args: unknown[]) => crm.addNote(...args),
  deleteNote: (...args: unknown[]) => crm.deleteNote(...args),
  setTag: (...args: unknown[]) => crm.setTag(...args),
}));

const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));

const idle = { message: null };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  for (const call of Object.values(crm))
    call.mockReset().mockResolvedValue(undefined);
  refresh.mockReset();
});

describe("addNoteAction", () => {
  it("adds the note, refreshes the profile and clears the form", async () => {
    expect(
      await addNoteAction(idle, form({ profileId: "p-1", body: "Birthday" })),
    ).toEqual({ message: null, body: "" });
    expect(crm.addNote).toHaveBeenCalledWith({
      profileId: "p-1",
      body: "Birthday",
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("keeps what was typed and says why when it can't be added", async () => {
    crm.addNote.mockRejectedValue(new CrmActionError(NOTE_EMPTY_MESSAGE));

    expect(
      await addNoteAction(idle, form({ profileId: "p-1", body: "  " })),
    ).toEqual({ message: NOTE_EMPTY_MESSAGE, body: "  " });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("lets any other failure through, so its details stay on the server", async () => {
    crm.addNote.mockRejectedValue(new Error("connection lost"));

    await expect(
      addNoteAction(idle, form({ profileId: "p-1", body: "Birthday" })),
    ).rejects.toThrow("connection lost");
  });
});

describe("deleteNoteAction", () => {
  it("deletes the note given", async () => {
    expect(await deleteNoteAction(idle, form({ noteId: "n-1" }))).toEqual({
      message: null,
      body: "",
    });
    expect(crm.deleteNote).toHaveBeenCalledWith({ noteId: "n-1" });
  });
});

describe("setTagAction", () => {
  it.each([
    ["true", true],
    ["false", false],
    ["anything else", false],
  ])("reads on=%j as %j", async (on, expected) => {
    await setTagAction(idle, form({ profileId: "p-1", tag: "vip", on }));

    expect(crm.setTag).toHaveBeenCalledWith({
      profileId: "p-1",
      tag: "vip",
      on: expected,
    });
  });
});
