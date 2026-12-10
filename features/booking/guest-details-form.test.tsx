import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { SavedGuestDetails, TableHold } from "@/lib/types";

import { GuestDetailsForm } from "./guest-details-form";

const hold: TableHold = {
  id: "hold-1",
  request: {
    locationId: "downtown",
    date: "2026-12-04",
    time: "19:00",
    partySize: 2,
  },
  expiresAt: new Date("2026-12-04T17:10:00Z"),
};

const saved: SavedGuestDetails = {
  name: "Alex Doe",
  email: "alex@example.com",
  phone: "416 555 0199",
};

function renderForm(loadSavedDetails: () => Promise<SavedGuestDetails | null>) {
  render(
    <GuestDetailsForm
      hold={hold}
      summary="Downtown · Fri 4 Dec · 7:00 pm · 2 guests"
      onConfirm={vi.fn()}
      loadSavedDetails={loadSavedDetails}
    />,
  );
}

describe("GuestDetailsForm prefill", () => {
  it("fills in a signed-in guest's name, email and phone", async () => {
    renderForm(async () => saved);

    await waitFor(() =>
      expect(screen.getByLabelText("Name")).toHaveValue("Alex Doe"),
    );
    expect(screen.getByLabelText("Email")).toHaveValue("alex@example.com");
    expect(screen.getByLabelText("Phone")).toHaveValue("416 555 0199");
  });

  it("never overwrites what the guest has already typed", async () => {
    const user = userEvent.setup();
    let resolve: (details: SavedGuestDetails) => void = () => {};
    renderForm(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );

    await user.type(screen.getByLabelText("Name"), "Sam Roe");
    resolve(saved);

    await waitFor(() =>
      expect(screen.getByLabelText("Email")).toHaveValue("alex@example.com"),
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Sam Roe");
  });

  it("leaves the form empty for anyone not signed in", async () => {
    const load = vi.fn(async () => null);
    renderForm(load);

    await waitFor(() => expect(load).toHaveBeenCalledOnce());
    expect(screen.getByLabelText("Name")).toHaveValue("");
    expect(screen.getByLabelText("Email")).toHaveValue("");
  });

  it("carries on without it when the lookup fails", async () => {
    const load = vi.fn(async () => {
      throw new Error("offline");
    });
    renderForm(load);

    await waitFor(() => expect(load).toHaveBeenCalledOnce());
    expect(screen.getByLabelText("Name")).toHaveValue("");
  });
});
