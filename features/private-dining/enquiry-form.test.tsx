import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addDays } from "date-fns";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { toIsoDate } from "@/lib/booking";
import {
  EVENT_DATE_PAST_MESSAGE,
  TOO_MANY_ENQUIRIES_MESSAGE,
  type EnquiryFields,
} from "@/lib/enquiries/rules";
import type { SavedGuestDetails } from "@/lib/types";

import type { SendEnquiryResult } from "./actions";
import { EnquiryForm } from "./enquiry-form";

// The form imports the Server Actions modules; their server-only imports
// aren't needed when each test injects its own.
vi.mock("./actions", () => ({ sendEnquiryAction: vi.fn() }));
vi.mock("@/features/booking/actions", () => ({
  getSavedGuestDetailsAction: vi.fn(async () => null),
}));

const date = toIsoDate(addDays(new Date(), 30));

const sent: SendEnquiryResult = {
  status: "sent",
  enquiry: {
    name: "Alex Doe",
    email: "alex@example.com",
    locationId: "old-town",
    date: "2027-02-12",
    partySize: 24,
  },
};

function renderForm(result: SendEnquiryResult | Error = sent) {
  const action = vi.fn<(fields: EnquiryFields) => Promise<SendEnquiryResult>>(
    async () => {
      if (result instanceof Error) throw result;
      return result;
    },
  );
  render(<EnquiryForm action={action} loadSavedDetails={async () => null} />);
  return { user: userEvent.setup(), action };
}

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Date"), date);
  await user.type(screen.getByLabelText("Group size"), "24");
  await user.type(screen.getByLabelText("Name"), "Alex Doe");
  await user.type(screen.getByLabelText("Email"), "alex@example.com");
}

const send = () => screen.getByRole("button", { name: "Send enquiry" });

describe("EnquiryForm", () => {
  it("starts at Old Town, the room with private dining", () => {
    renderForm();

    expect(screen.getByLabelText("Location")).toHaveDisplayValue("Old Town");
  });

  it("can't be sent until the page can answer", () => {
    const html = renderToString(<EnquiryForm />);

    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send enquiry/);
    expect(html).toContain("Sending an enquiry needs JavaScript.");
    renderForm();
    expect(send()).toBeEnabled();
  });

  it("ties each problem to its field and focuses the first", async () => {
    const { user, action } = renderForm();

    await user.click(send());

    const dateField = screen.getByLabelText("Date");
    expect(dateField).toHaveFocus();
    expect(dateField).toBeInvalid();
    expect(dateField).toHaveAccessibleDescription(/^Choose a date/);
    expect(screen.getByLabelText("Group size")).toHaveAccessibleDescription(
      "Enter roughly how many guests.",
    );
    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("Phone (optional)")).not.toHaveAttribute(
      "aria-invalid",
    );
    expect(action).not.toHaveBeenCalled();
  });

  it("drops a field's problem once it's edited, and only that one", async () => {
    const { user } = renderForm();
    await user.click(send());

    await user.type(screen.getByLabelText("Group size"), "2");

    expect(screen.getByLabelText("Group size")).not.toHaveAttribute(
      "aria-invalid",
    );
    expect(screen.getByLabelText("Date")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("sends what was typed, then confirms it with focus on the heading", async () => {
    const { user, action } = renderForm();
    await fill(user);
    await user.selectOptions(screen.getByLabelText("Location"), "Riverside");
    await user.type(
      screen.getByLabelText("Budget (optional)"),
      "about 60 a head",
    );

    await user.click(send());

    const heading = await screen.findByRole("heading", {
      name: "Thank you, Alex Doe. We have your enquiry.",
    });
    expect(heading).toHaveFocus();
    expect(screen.getByText("alex@example.com")).toBeInTheDocument();
    expect(screen.getByText("Friday 12 February 2027")).toBeInTheDocument();
    expect(screen.getByText("24 guests")).toBeInTheDocument();
    expect(action).toHaveBeenCalledExactlyOnceWith({
      date,
      partySize: "24",
      locationId: "riverside",
      budget: "about 60 a head",
      occasion: "",
      message: "",
      name: "Alex Doe",
      email: "alex@example.com",
      phone: "",
    });

    await user.click(
      screen.getByRole("button", { name: "Send another enquiry" }),
    );
    expect(screen.getByLabelText("Date")).toHaveValue("");
  });

  it("shows what the server refused, keeping what was typed", async () => {
    const { user } = renderForm({
      status: "error",
      errors: { date: EVENT_DATE_PAST_MESSAGE },
      message: null,
    });
    await fill(user);

    await user.click(send());

    expect(await screen.findByText(EVENT_DATE_PAST_MESSAGE)).toBeVisible();
    expect(screen.getByLabelText("Date")).toHaveFocus();
    expect(screen.getByLabelText("Name")).toHaveValue("Alex Doe");
  });

  it("says why it couldn't be sent when that isn't about a field", async () => {
    const { user } = renderForm({
      status: "error",
      errors: {},
      message: TOO_MANY_ENQUIRIES_MESSAGE,
    });
    await fill(user);

    await user.click(send());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      TOO_MANY_ENQUIRIES_MESSAGE,
    );
  });

  it("keeps what was typed when the connection drops", async () => {
    const { user } = renderForm(new Error("fetch failed"));
    await fill(user);

    await user.click(send());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Something went wrong. Please try again.",
    );
    expect(screen.getByLabelText("Email")).toHaveValue("alex@example.com");
    expect(send()).toBeEnabled();
  });

  it("fills in a signed-in guest's details, but not over what's typed", async () => {
    let resolve: (saved: SavedGuestDetails) => void = () => {};
    const loading = new Promise<SavedGuestDetails>((done) => {
      resolve = done;
    });
    const load = () => loading;
    const user = userEvent.setup();
    render(<EnquiryForm action={vi.fn()} loadSavedDetails={load} />);
    await user.type(screen.getByLabelText("Name"), "Office party");

    resolve({
      name: "Alex Doe",
      email: "alex@example.com",
      phone: "416 555 0123",
    });

    await vi.waitFor(() =>
      expect(screen.getByLabelText("Email")).toHaveValue("alex@example.com"),
    );
    expect(screen.getByLabelText("Phone (optional)")).toHaveValue(
      "416 555 0123",
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Office party");
  });
});
