import { beforeEach, describe, expect, it, vi } from "vitest";

import { findProfileIdByReference, listGuests } from "@/lib/db/guest-directory";

import { searchGuests } from "./index";

const requireStaff = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth", () => ({ requireStaff }));
vi.mock("@/lib/db", () => ({ getDb: () => "db" }));
vi.mock("@/lib/db/guest-directory", () => ({
  findProfileIdByReference: vi.fn(),
  listGuests: vi.fn(),
}));

const ID = "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60";
const guest = {
  id: ID,
  name: "Robin Ash",
  email: "robin@example.com",
  visits: 1,
  noShows: 0,
  lastVisit: "2026-11-02",
  tags: [],
  nextBooking: null,
};

beforeEach(() => {
  vi.mocked(requireStaff).mockReset().mockResolvedValue({ id: "staff" });
  vi.mocked(findProfileIdByReference).mockReset().mockResolvedValue(null);
  vi.mocked(listGuests)
    .mockReset()
    .mockResolvedValue({ guests: [guest], next: null });
});

describe("searchGuests", () => {
  it("checks the session before anything else", async () => {
    vi.mocked(requireStaff).mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(searchGuests({ q: "robin" })).rejects.toThrow("NEXT_REDIRECT");
    expect(listGuests).not.toHaveBeenCalled();
    expect(findProfileIdByReference).not.toHaveBeenCalled();
  });

  it("lists a page of a search, with the next page's cursor", async () => {
    vi.mocked(listGuests).mockResolvedValue({
      guests: [guest],
      next: { lastVisit: "2026-11-02", id: ID },
    });

    expect(await searchGuests({ q: "  robin  ash " })).toEqual({
      kind: "list",
      query: "robin ash",
      guests: [guest],
      paged: false,
      next: `2026-11-02_${ID}`,
    });
    expect(listGuests).toHaveBeenCalledWith("db", {
      query: "robin ash",
      after: null,
    });
  });

  it("starts after a valid cursor, and from the first page otherwise", async () => {
    await searchGuests({ cursor: `2026-11-02_${ID}` });
    expect(listGuests).toHaveBeenLastCalledWith("db", {
      query: "",
      after: { lastVisit: "2026-11-02", id: ID },
    });

    expect(await searchGuests({ cursor: "nonsense" })).toMatchObject({
      paged: false,
    });
    expect(listGuests).toHaveBeenLastCalledWith("db", {
      query: "",
      after: null,
    });
  });

  it("goes straight to the guest of a booking reference, with or without HW-", async () => {
    vi.mocked(findProfileIdByReference).mockResolvedValue(ID);

    expect(await searchGuests({ q: "hw-7k3q9p" })).toEqual({
      kind: "reference",
      profileId: ID,
    });
    expect(await searchGuests({ q: "7K3Q9P" })).toEqual({
      kind: "reference",
      profileId: ID,
    });
    expect(findProfileIdByReference).toHaveBeenCalledWith("db", "7K3Q9P");
    expect(listGuests).not.toHaveBeenCalled();
  });

  it("searches as usual when a reference-shaped search finds no booking", async () => {
    expect(await searchGuests({ q: "Parker" })).toMatchObject({
      kind: "list",
      query: "Parker",
    });
    expect(findProfileIdByReference).toHaveBeenCalledWith("db", "PARKER");
  });

  it("doesn't look up references for searches that can't be one, or on later pages", async () => {
    await searchGuests({ q: "Robin Ash" });
    await searchGuests({ q: "7K3Q9P", cursor: `2026-11-02_${ID}` });

    expect(findProfileIdByReference).not.toHaveBeenCalled();
  });
});
