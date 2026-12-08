import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { INVALID_CREDENTIALS_MESSAGE } from "@/lib/auth/rules";

import type { SignInState } from "./actions";
import { SignInForm } from "./sign-in-form";

// The form imports the Server Actions module; its server-only imports
// aren't needed when the test injects the action.
vi.mock("./actions", () => ({ signInAction: vi.fn() }));

describe("SignInForm", () => {
  it("labels both fields for password managers and screen readers", () => {
    render(<SignInForm action={vi.fn()} />);

    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "autocomplete",
      "username",
    );
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "type",
      "password",
    );
  });

  it("sends what was typed, then shows why it failed and keeps the email", async () => {
    const action = vi.fn(
      async (_: SignInState, data: FormData): Promise<SignInState> => ({
        message: INVALID_CREDENTIALS_MESSAGE,
        email: String(data.get("email")),
      }),
    );
    const user = userEvent.setup();
    render(<SignInForm action={action} />);

    await user.type(screen.getByLabelText("Email"), "sam@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      INVALID_CREDENTIALS_MESSAGE,
    );
    const sent = action.mock.calls[0][1];
    expect(sent.get("email")).toBe("sam@example.com");
    expect(sent.get("password")).toBe("wrong password");
    expect(screen.getByLabelText("Email")).toHaveValue("sam@example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      INVALID_CREDENTIALS_MESSAGE,
    );
  });
});
