import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  CHECK_INBOX_MESSAGE,
  GUEST_INVALID_CREDENTIALS_MESSAGE,
  INVALID_VERIFICATION_LINK_MESSAGE,
  NEW_LINK_SENT_MESSAGE,
} from "@/lib/accounts/rules";

import type {
  GuestSignInState,
  NewLinkState,
  SignUpState,
  VerifyEmailState,
} from "./actions";
import { NewLinkForm } from "./new-link-form";
import { GuestSignInForm } from "./sign-in-form";
import { SignUpForm } from "./sign-up-form";
import { VerifyEmailForm } from "./verify-email-form";

// The forms import the Server Actions module; its server-only imports
// aren't needed when each test injects the action.
vi.mock("./actions", () => ({
  guestSignInAction: vi.fn(),
  requestNewLinkAction: vi.fn(),
  signUpAction: vi.fn(),
  verifyEmailAction: vi.fn(),
}));

describe("SignUpForm", () => {
  it("labels every field for password managers and screen readers", () => {
    render(<SignUpForm action={vi.fn()} />);

    expect(screen.getByLabelText("Name")).toHaveAttribute(
      "autocomplete",
      "name",
    );
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      "12 to 128 characters.",
    );
  });

  it("sends what was typed, then says to check the inbox", async () => {
    const action = vi.fn(
      async (_: SignUpState, data: FormData): Promise<SignUpState> => ({
        status: "sent",
        message: CHECK_INBOX_MESSAGE,
        name: String(data.get("name")),
        email: String(data.get("email")),
      }),
    );
    const user = userEvent.setup();
    render(<SignUpForm action={action} />);

    await user.type(screen.getByLabelText("Name"), "Alex Doe");
    await user.type(screen.getByLabelText("Email"), "alex@example.com");
    await user.type(screen.getByLabelText("Password"), "correct horse battery");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      CHECK_INBOX_MESSAGE,
    );
    const sent = action.mock.calls[0][1];
    expect(Object.fromEntries(sent)).toEqual({
      name: "Alex Doe",
      email: "alex@example.com",
      password: "correct horse battery",
    });
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("keeps the name and email after a refusal and says why", async () => {
    const action = vi.fn(
      async (_: SignUpState, data: FormData): Promise<SignUpState> => ({
        status: "error",
        message: "Choose a password of 12 to 128 characters.",
        name: String(data.get("name")),
        email: String(data.get("email")),
      }),
    );
    const user = userEvent.setup();
    render(<SignUpForm action={action} />);

    await user.type(screen.getByLabelText("Name"), "Alex Doe");
    await user.type(screen.getByLabelText("Email"), "alex@example.com");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Choose a password of 12 to 128 characters.",
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Alex Doe");
    expect(screen.getByLabelText("Email")).toHaveValue("alex@example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });
});

describe("GuestSignInForm", () => {
  it("shows why an attempt failed and keeps the email", async () => {
    const action = vi.fn(
      async (
        _: GuestSignInState,
        data: FormData,
      ): Promise<GuestSignInState> => ({
        message: GUEST_INVALID_CREDENTIALS_MESSAGE,
        email: String(data.get("email")),
      }),
    );
    const user = userEvent.setup();
    render(<GuestSignInForm action={action} />);

    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "autocomplete",
      "username",
    );
    await user.type(screen.getByLabelText("Email"), "alex@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      GUEST_INVALID_CREDENTIALS_MESSAGE,
    );
    expect(screen.getByLabelText("Email")).toHaveValue("alex@example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      GUEST_INVALID_CREDENTIALS_MESSAGE,
    );
  });
});

describe("VerifyEmailForm", () => {
  it("posts the token from the link when the button is pressed", async () => {
    const action = vi.fn<
      (state: VerifyEmailState, data: FormData) => Promise<VerifyEmailState>
    >(async () => ({ message: INVALID_VERIFICATION_LINK_MESSAGE }));
    const user = userEvent.setup();
    render(<VerifyEmailForm token="signed.token" action={action} />);

    expect(action).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Confirm my email" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      INVALID_VERIFICATION_LINK_MESSAGE,
    );
    expect(action.mock.calls[0][1].get("token")).toBe("signed.token");
  });
});

describe("NewLinkForm", () => {
  it("sends the email and shows the same answer whatever it is", async () => {
    const action = vi.fn(
      async (_: NewLinkState, data: FormData): Promise<NewLinkState> => ({
        status: "sent",
        message: NEW_LINK_SENT_MESSAGE,
        email: String(data.get("email")),
      }),
    );
    const user = userEvent.setup();
    render(<NewLinkForm action={action} />);

    await user.type(screen.getByLabelText("Email"), "alex@example.com");
    await user.click(screen.getByRole("button", { name: "Send a new link" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      NEW_LINK_SENT_MESSAGE,
    );
    expect(action.mock.calls[0][1].get("email")).toBe("alex@example.com");
  });
});
