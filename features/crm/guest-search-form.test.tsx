import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { use } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GuestSearchForm } from "./guest-search-form";

let search = "";
/** While set, reading the URL suspends, as it does until the page hydrates. */
let urlPending: Promise<void> | null = null;
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    if (urlPending) use(urlPending);
    return new URLSearchParams(search);
  },
}));
// next/form needs the App Router; a plain GET form behaves the same here.
vi.mock("next/form", () => ({
  default: (props: ComponentProps<"form">) => <form {...props} />,
}));

beforeEach(() => {
  search = "";
  urlPending = null;
});

describe("GuestSearchForm", () => {
  it("is a labelled search that sends ?q= to the directory", () => {
    render(<GuestSearchForm />);

    const form = screen.getByRole("search", { name: "Guests" });
    expect(form).toHaveAttribute("action", "/host/guests");
    expect(form).not.toHaveAttribute("method", "post");
    const field = screen.getByRole("searchbox", { name: "Search guests" });
    expect(field).toHaveAttribute("name", "q");
    expect(field).toHaveAccessibleDescription(
      "A name, email, phone number or booking reference.",
    );
    expect(screen.getByRole("button", { name: "Search" })).toHaveAttribute(
      "type",
      "submit",
    );
  });

  it("shows the URL's search", () => {
    search = "q=Robin%20Ash";
    render(<GuestSearchForm />);

    expect(
      screen.getByRole("searchbox", { name: "Search guests" }),
    ).toHaveValue("Robin Ash");
  });

  it("keeps the form, and what's typed, while the URL is still being read", async () => {
    let resolve = () => {};
    urlPending = new Promise<void>((done) => {
      resolve = done;
    });
    search = "q=robin";
    render(<GuestSearchForm />);

    const field = screen.getByRole("searchbox", { name: "Search guests" });
    await userEvent.type(field, "sam");
    expect(field).toHaveValue("sam");

    urlPending = null;
    await act(async () => resolve());

    // The same field, now showing the URL's search.
    expect(screen.getByRole("searchbox", { name: "Search guests" })).toBe(
      field,
    );
    expect(field).toHaveValue("robin");
  });
});
