import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Guest } from "@/lib/accounts";

import { CurrentHeaderAccountLink, CurrentMobileNavLink } from "./account-nav";
import { MobileNav } from "./mobile-nav";

let guest: Guest | null = null;
let sessionError: Error | null = null;
vi.mock("@/lib/accounts", () => ({
  getCurrentGuest: async () => {
    if (sessionError) throw sessionError;
    return guest;
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  unstable_rethrow: () => {},
}));

const signedIn: Guest = {
  id: "guest-1",
  name: "Alex Doe",
  email: "alex@example.com",
  emailVerified: true,
  phone: null,
  createdAt: new Date("2026-11-01T12:00:00Z"),
  preferences: {
    reminderEmails: true,
    defaultPartySize: null,
    favouriteLocationId: null,
  },
};

beforeEach(() => {
  guest = null;
  sessionError = null;
});

describe("CurrentHeaderAccountLink", () => {
  it("offers sign-in to visitors", async () => {
    render(await CurrentHeaderAccountLink());

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("leads a signed-in guest to their account", async () => {
    guest = signedIn;

    render(await CurrentHeaderAccountLink());

    expect(screen.getByRole("link", { name: "Your account" })).toHaveAttribute(
      "href",
      "/account",
    );
  });
});

describe("when the session can't be read", () => {
  it("offers sign-in, so the page around the header still shows", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    sessionError = new Error("database is down");

    render(await CurrentHeaderAccountLink());

    expect(screen.getByRole("link", { name: "Sign in" })).toBeVisible();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});

describe("the mobile drawer's account link", () => {
  async function openDrawer() {
    const user = userEvent.setup();
    render(<MobileNav accountLink={await CurrentMobileNavLink()} />);
    await user.click(screen.getByRole("button", { name: "Open menu" }));
    return screen.getByRole("dialog", { name: "Menu" });
  }

  it("offers sign-in to visitors", async () => {
    const drawer = await openDrawer();

    expect(
      within(drawer).getByRole("link", { name: "Sign in" }),
    ).toHaveAttribute("href", "/sign-in");
  });

  it("leads a signed-in guest to their account, after the main links", async () => {
    guest = signedIn;

    const drawer = await openDrawer();

    const links = within(within(drawer).getByRole("navigation")).getAllByRole(
      "link",
    );
    expect(links.at(-1)).toHaveTextContent("Your account");
    expect(links.at(-1)).toHaveAttribute("href", "/account");
  });
});
