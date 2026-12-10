import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  PASSWORD_CHANGED_MESSAGE,
  PREFERENCES_SAVED_MESSAGE,
  PROFILE_SAVED_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
} from "@/lib/accounts/rules";

import type {
  ChangePasswordState,
  PreferencesState,
  ProfileState,
} from "./settings-actions";
import {
  ChangePasswordForm,
  DeleteAccountForm,
  PreferencesForm,
  ProfileForm,
} from "./settings-forms";

// The forms import the Server Actions module; its server-only imports
// aren't needed when each test injects the action.
vi.mock("./settings-actions", () => ({
  changePasswordAction: vi.fn(),
  deleteAccountAction: vi.fn(),
  updatePreferencesAction: vi.fn(),
  updateProfileAction: vi.fn(),
}));

describe("ProfileForm", () => {
  it("starts with the guest's details and shows what was saved", async () => {
    const action = vi.fn(
      async (_: ProfileState, data: FormData): Promise<ProfileState> => ({
        status: "saved",
        message: PROFILE_SAVED_MESSAGE,
        name: String(data.get("name")),
        phone: String(data.get("phone")),
      }),
    );
    const user = userEvent.setup();
    render(<ProfileForm name="Alex Doe" phone={null} action={action} />);

    expect(screen.getByLabelText("Name")).toHaveValue("Alex Doe");
    expect(screen.getByLabelText("Phone")).toHaveValue("");
    expect(screen.getByLabelText("Phone")).toHaveAccessibleDescription(
      "Optional.",
    );
    await user.type(screen.getByLabelText("Phone"), "416 555 0199");
    await user.click(screen.getByRole("button", { name: "Save details" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      PROFILE_SAVED_MESSAGE,
    );
    expect(screen.getByLabelText("Phone")).toHaveValue("416 555 0199");
  });
});

describe("PreferencesForm", () => {
  it("starts with the guest's preferences and posts what they choose", async () => {
    let posted: Record<string, FormDataEntryValue> = {};
    const action = vi.fn(
      async (
        _: PreferencesState,
        data: FormData,
      ): Promise<PreferencesState> => {
        posted = Object.fromEntries(data);
        return { status: "saved", message: PREFERENCES_SAVED_MESSAGE };
      },
    );
    const user = userEvent.setup();
    render(
      <PreferencesForm
        preferences={{
          reminderEmails: true,
          defaultPartySize: 2,
          favouriteLocationId: null,
        }}
        action={action}
      />,
    );

    const reminders = screen.getByRole("checkbox", {
      name: "Email me a reminder the day before a booking",
    });
    expect(reminders).toBeChecked();
    expect(screen.getByLabelText("Usual party size")).toHaveValue("2");
    expect(screen.getByLabelText("Favourite location")).toHaveValue("");

    await user.click(reminders);
    await user.selectOptions(screen.getByLabelText("Usual party size"), "");
    await user.selectOptions(
      screen.getByLabelText("Favourite location"),
      "riverside",
    );
    await user.click(screen.getByRole("button", { name: "Save preferences" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      PREFERENCES_SAVED_MESSAGE,
    );
    expect(posted).toEqual({
      defaultPartySize: "",
      favouriteLocationId: "riverside",
    });
  });

  it("shows why a choice was refused", async () => {
    const user = userEvent.setup();
    render(
      <PreferencesForm
        preferences={{
          reminderEmails: false,
          defaultPartySize: null,
          favouriteLocationId: "downtown",
        }}
        action={async () => ({
          status: "error",
          message: "Choose a location from the list.",
        })}
      />,
    );

    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByLabelText("Favourite location")).toHaveValue("downtown");
    await user.click(screen.getByRole("button", { name: "Save preferences" }));

    expect(
      await screen.findByText("Choose a location from the list."),
    ).toBeInTheDocument();
  });
});

describe("ChangePasswordForm", () => {
  it("labels each password for password managers", () => {
    render(<ChangePasswordForm action={vi.fn()} />);

    expect(screen.getByLabelText("Current password")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    expect(screen.getByLabelText("New password")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
    expect(screen.getByLabelText("Confirm new password")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
  });

  it("posts the three passwords and says what happened", async () => {
    const action = vi.fn<
      (s: ChangePasswordState, d: FormData) => Promise<ChangePasswordState>
    >(async () => ({ status: "saved", message: PASSWORD_CHANGED_MESSAGE }));
    const user = userEvent.setup();
    render(<ChangePasswordForm action={action} />);

    await user.type(
      screen.getByLabelText("Current password"),
      "correct horse battery",
    );
    await user.type(screen.getByLabelText("New password"), "a new password!");
    await user.type(
      screen.getByLabelText("Confirm new password"),
      "a new password!",
    );
    await user.click(screen.getByRole("button", { name: "Change password" }));

    const sent = action.mock.calls[0][1];
    expect(sent.get("currentPassword")).toBe("correct horse battery");
    expect(sent.get("newPassword")).toBe("a new password!");
    expect(sent.get("confirmPassword")).toBe("a new password!");
    expect(await screen.findByRole("status")).toHaveTextContent(
      PASSWORD_CHANGED_MESSAGE,
    );
  });
});

describe("DeleteAccountForm", () => {
  it("asks for the password and says when it's wrong", async () => {
    const action = vi.fn(async () => ({ message: WRONG_PASSWORD_MESSAGE }));
    const user = userEvent.setup();
    render(<DeleteAccountForm action={action} />);

    await user.type(screen.getByLabelText("Password"), "not the password");
    await user.click(screen.getByRole("button", { name: "Delete my account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      WRONG_PASSWORD_MESSAGE,
    );
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      WRONG_PASSWORD_MESSAGE,
    );
  });
});
