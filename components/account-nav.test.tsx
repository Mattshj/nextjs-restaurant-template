import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Guest } from "@/lib/accounts";

import { CurrentHeaderAccountLink } from "./account-nav";

let guest: Guest | null = null;
vi.mock("@/lib/accounts", () => ({ getCurrentGuest: async () => guest }));

async function renderLink() {
  render(await CurrentHeaderAccountLink());
}

beforeEach(() => {
  guest = null;
});

describe("CurrentHeaderAccountLink", () => {
  it("offers sign-in to visitors", async () => {
    await renderLink();

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("leads a signed-in guest to their account", async () => {
    guest = {
      id: "guest-1",
      name: "Alex Doe",
      email: "alex@example.com",
      emailVerified: true,
    };

    await renderLink();

    expect(screen.getByRole("link", { name: "Your account" })).toHaveAttribute(
      "href",
      "/account",
    );
  });
});
