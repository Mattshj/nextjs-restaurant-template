import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import Home from "./page";

// Outside the Next.js router, useSearchParams has no URL to read.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

describe("Home page", () => {
  it("renders a main landmark with a single top-level heading", () => {
    render(<Home />);

    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});

describe("Home page photos", () => {
  it("describes the hero and each room, and leaves dish photos to their captions", () => {
    render(<Home />);

    expect(
      screen.getByRole("img", {
        name: /hanger steak and ember-roasted carrots/,
      }),
    ).toBeInTheDocument();
    for (const room of [
      /chef’s counter/,
      /patio beside the river/,
      /private dinner/,
    ]) {
      expect(screen.getByRole("img", { name: room })).toBeInTheDocument();
    }
    // Decorative: the dish's name and description sit right below.
    const images = Array.from(document.querySelectorAll("img"));
    expect(images.filter((image) => image.alt === "")).toHaveLength(3);
  });
});
