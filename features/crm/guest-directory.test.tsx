import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { GuestListing } from "@/lib/types";

import { GuestDirectory } from "./guest-directory";

const ID = "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60";

const robin: GuestListing = {
  id: ID,
  name: "Robin Ash",
  email: "robin@example.com",
  visits: 3,
  noShows: 1,
  lastVisit: "2026-11-06",
  tags: ["vip", "allergy"],
  nextBooking: { locationId: "downtown", date: "2026-12-11", time: "19:00" },
};

const newcomer: GuestListing = {
  id: "1c6d7b4f-3a2e-4d9c-8f8b-2e3d4c5b6a71",
  name: "",
  email: "sam@example.com",
  visits: 0,
  noShows: 0,
  lastVisit: null,
  tags: [],
  nextBooking: null,
};

describe("GuestDirectory", () => {
  it("lists each guest with a link to their profile, their numbers and their next booking", () => {
    render(
      <GuestDirectory
        query=""
        guests={[robin, newcomer]}
        paged={false}
        next={null}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "All guests" }),
    ).toBeInTheDocument();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);

    const first = within(rows[0]);
    expect(first.getByRole("link", { name: "Robin Ash" })).toHaveAttribute(
      "href",
      `/host/guests/${ID}`,
    );
    expect(first.getByText("robin@example.com")).toBeInTheDocument();
    expect(
      within(first.getByRole("list", { name: "Tags" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Allergy", "VIP"]);
    expect(first.getByText("Fri 6 Nov 2026")).toBeInTheDocument();
    expect(first.getByText("Fri 11 Dec 2026, 7:00 pm")).toBeInTheDocument();
    expect(first.getByText("Downtown")).toBeInTheDocument();
    expect(rows[0].querySelectorAll("td")[0]).toHaveTextContent("3");
    expect(rows[0].querySelectorAll("td")[1]).toHaveTextContent("1");

    // No name on file: the email stands in.
    const second = within(rows[1]);
    expect(
      second.getByRole("link", { name: "sam@example.com" }),
    ).toBeInTheDocument();
    expect(second.queryByRole("list", { name: "Tags" })).toBeNull();
    expect(second.getByText("Not yet")).toBeInTheDocument();
    expect(second.getByText("None")).toBeInTheDocument();

    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });

  it("links the next page with its cursor, and back to the first", () => {
    render(
      <GuestDirectory
        query="robin ash"
        guests={[robin]}
        paged
        next={`2026-11-06_${ID}`}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Guests matching “robin ash”" }),
    ).toBeInTheDocument();
    const pages = within(screen.getByRole("navigation", { name: "Pages" }));
    expect(pages.getByRole("link", { name: "First page" })).toHaveAttribute(
      "href",
      "/host/guests?q=robin+ash",
    );
    expect(pages.getByRole("link", { name: "Next page" })).toHaveAttribute(
      "href",
      `/host/guests?q=robin+ash&cursor=2026-11-06_${ID}`,
    );
  });

  it("says when nothing matches, there's no one yet, or the pages have run out", () => {
    const { rerender } = render(
      <GuestDirectory query="zed" guests={[]} paged={false} next={null} />,
    );
    expect(screen.getByText(/No guests match that search/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();

    rerender(<GuestDirectory query="" guests={[]} paged={false} next={null} />);
    expect(screen.getByText(/No guests yet/)).toBeInTheDocument();

    rerender(<GuestDirectory query="" guests={[]} paged next={null} />);
    expect(screen.getByText("No more guests.")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "First page" }),
    ).toBeInTheDocument();
  });
});
