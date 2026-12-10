import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  INVALID_RESET_LINK_MESSAGE,
  PASSWORDS_DIFFER_MESSAGE,
  RESET_LINK_SENT_MESSAGE,
} from "@/lib/accounts/rules";

import type {
  ForgotPasswordState,
  ResetPasswordState,
} from "./password-actions";
import { ForgotPasswordForm, ResetPasswordForm } from "./password-forms";
import { GuestSignInForm } from "./sign-in-form";

// The forms import the Server Actions modules; their server-only imports
// aren't needed when each test injects the action.
vi.mock("./password-actions", () => ({
  requestPasswordResetAction: vi.fn(),
  resetPasswordAction: vi.fn(),
}));
vi.mock("./actions", () => ({ guestSignInAction: vi.fn() }));

describe("the sign-in form", () => {
  it("links to the forgotten password page", () => {
    render(<GuestSignInForm action={vi.fn()} />);

    expect(
      screen.getByRole("link", { name: "Forgot your password?" }),
    ).toHaveAttribute("href", "/forgot-password");
  });
});

describe("ForgotPasswordForm", () => {
  it("sends the email, then says the same whatever the answer", async () => {
    const action = vi.fn(
      async (
        _: ForgotPasswordState,
        data: FormData,
      ): Promise<ForgotPasswordState> => ({
        status: "sent",
        message: RESET_LINK_SENT_MESSAGE,
        email: String(data.get("email")),
      }),
    );
    const user = userEvent.setup();
    render(<ForgotPasswordForm action={action} />);

    await user.type(screen.getByLabelText("Email"), "alex@example.com");
    await user.click(screen.getByRole("button", { name: "Email me a link" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      RESET_LINK_SENT_MESSAGE,
    );
    expect(action.mock.calls[0][1].get("email")).toBe("alex@example.com");
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  });
});

describe("ResetPasswordForm", () => {
  it("posts the token with the new password, typed twice", async () => {
    const action = vi.fn<
      (s: ResetPasswordState, d: FormData) => Promise<ResetPasswordState>
    >(async () => ({ message: PASSWORDS_DIFFER_MESSAGE, linkFailed: false }));
    const user = userEvent.setup();
    render(<ResetPasswordForm token="reset-token" action={action} />);

    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(
      "12 to 128 characters.",
    );
    await user.type(screen.getByLabelText("New password"), "a new password!");
    await user.type(
      screen.getByLabelText("Confirm new password"),
      "a new password?",
    );
    await user.click(screen.getByRole("button", { name: "Set new password" }));

    const sent = action.mock.calls[0][1];
    expect(sent.get("token")).toBe("reset-token");
    expect(sent.get("password")).toBe("a new password!");
    expect(sent.get("confirmPassword")).toBe("a new password?");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      PASSWORDS_DIFFER_MESSAGE,
    );
    // Still the form: the guest can try again.
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
  });

  it("offers a new link once the link has failed", async () => {
    const user = userEvent.setup();
    render(
      <ResetPasswordForm
        token="used-token"
        action={async () => ({
          message: INVALID_RESET_LINK_MESSAGE,
          linkFailed: true,
        })}
      />,
    );

    await user.type(screen.getByLabelText("New password"), "a new password!");
    await user.type(
      screen.getByLabelText("Confirm new password"),
      "a new password!",
    );
    await user.click(screen.getByRole("button", { name: "Set new password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      INVALID_RESET_LINK_MESSAGE,
    );
    expect(
      screen.getByRole("link", { name: "Ask for a new link" }),
    ).toHaveAttribute("href", "/forgot-password");
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });
});
