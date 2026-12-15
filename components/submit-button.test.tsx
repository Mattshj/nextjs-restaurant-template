import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SubmitButton } from "./submit-button";

describe("SubmitButton", () => {
  it("is off in the server's HTML, so nobody posts before hydration", () => {
    document.body.innerHTML = renderToString(
      <SubmitButton>Sign in</SubmitButton>,
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
    document.body.innerHTML = "";
  });

  it("submits once the page has hydrated", () => {
    render(<SubmitButton>Sign in</SubmitButton>);
    const button = screen.getByRole("button", { name: "Sign in" });
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("type", "submit");
  });

  it("is off while the form is being sent", () => {
    render(<SubmitButton disabled>Signing in…</SubmitButton>);
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
  });
});
