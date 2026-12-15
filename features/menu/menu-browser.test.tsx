import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { menuItems } from "@/lib/data/menu";

import { MenuBrowser } from "./menu-browser";

let search = "";
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search),
}));

beforeEach(() => {
  search = "";
  window.history.replaceState(null, "", "/menu");
});

const dishNames = () =>
  screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);

describe("MenuBrowser", () => {
  it("lists every dish with its allergens", () => {
    render(<MenuBrowser />);

    expect(dishNames()).toEqual(menuItems.map((item) => item.name));
    const bread = screen.getByRole("heading", { name: "Hearth bread" });
    expect(bread.closest("article")).toHaveTextContent("Contains gluten, milk");
    expect(screen.getByRole("status")).toHaveTextContent(
      `Showing all ${menuItems.length}`,
    );
  });

  it("filters by diet, and keeps the choice in the URL", async () => {
    const user = userEvent.setup();
    render(<MenuBrowser />);

    await user.click(screen.getByRole("radio", { name: "Vegan" }));

    expect(dishNames()).toContain("Charred leeks");
    expect(dishNames()).not.toContain("Hanger steak");
    expect(window.location.search).toBe("?diet=vegan");
  });

  it("leaves out dishes with the chosen allergens, by keyboard", async () => {
    const user = userEvent.setup();
    render(<MenuBrowser />);
    const group = screen.getByRole("toolbar", {
      name: "Leave out dishes with",
    });

    within(group).getByRole("button", { name: "Gluten" }).focus();
    await user.keyboard(" {ArrowRight} ");

    expect(window.location.search).toBe("?without=gluten,milk");
    expect(dishNames()).not.toContain("Hearth bread");
    expect(dishNames()).not.toContain("Roast squash soup");
  });

  it("starts from the URL's filter, and clears it", async () => {
    search = "diet=vegan&without=sesame";
    const user = userEvent.setup();
    render(<MenuBrowser />);

    expect(screen.getByRole("radio", { name: "Vegan" })).toBeChecked();
    expect(dishNames()).not.toContain("Hearth-roasted cauliflower");

    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(dishNames()).toHaveLength(menuItems.length);
    expect(window.location.search).toBe("");
  });
});
