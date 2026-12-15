import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "@/components/ui/sonner";
import type { EnquiryPage } from "@/lib/enquiries";
import { ENQUIRY_CHANGED_MESSAGE } from "@/lib/enquiries/rules";
import type { StaffEnquiry } from "@/lib/types";

import { changeEnquiryStatusAction, type EnquiryStatusState } from "./actions";
import { EnquiryFilter, EnquiryList } from "./enquiry-list";

vi.mock("./actions", () => ({ changeEnquiryStatusAction: vi.fn() }));

const ID = "0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60";

function enquiry(overrides: Partial<StaffEnquiry> = {}): StaffEnquiry {
  return {
    id: ID,
    name: "Alex Doe",
    email: "alex@example.com",
    phone: "(416) 555-0123",
    locationId: "old-town",
    timeZone: "America/Toronto",
    date: "2027-02-12",
    partySize: 24,
    budget: "about 60 a head",
    occasion: null,
    message: "Two coeliacs.\nA ramp, please.",
    status: "new",
    sentAt: "2026-12-04T23:05:00.000Z",
    changes: [],
    ...overrides,
  };
}

const counts = { new: 3, contacted: 1, confirmed: 0, closed: 2 };

function page(overrides: Partial<EnquiryPage> = {}): EnquiryPage {
  return {
    status: null,
    counts,
    enquiries: [enquiry()],
    paged: false,
    next: null,
    ...overrides,
  };
}

function renderList(overrides: Partial<EnquiryPage> = {}) {
  render(
    <>
      <EnquiryList page={page(overrides)} />
      <Toaster />
    </>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  vi.mocked(changeEnquiryStatusAction).mockReset();
});

describe("EnquiryFilter", () => {
  it("links to each status with its count, marking the one shown", () => {
    render(<EnquiryFilter status="contacted" counts={counts} />);

    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(
      ["All (6)", "New (3)", "Contacted (1)", "Confirmed (0)", "Closed (2)"],
    );
    const current = screen.getByRole("link", { current: "page" });
    expect(current).toHaveTextContent("Contacted (1)");
    expect(current).toHaveAttribute("href", "/host/enquiries?status=contacted");
  });
});

describe("EnquiryList", () => {
  it("shows what the guest asked for and how to reply", () => {
    renderList();

    const card = screen.getByRole("article", { name: "Alex Doe" });
    for (const text of [
      "Fri 12 Feb 2027",
      "Old Town",
      "24 guests",
      "about 60 a head",
    ]) {
      expect(within(card).getByText(text)).toBeInTheDocument();
    }
    expect(
      within(card).getByRole("link", { name: "alex@example.com" }),
    ).toHaveAttribute("href", "mailto:alex@example.com");
    expect(
      within(card).getByRole("link", { name: "(416) 555-0123" }),
    ).toHaveAttribute("href", "tel:4165550123");
    expect(within(card).getByText(/A ramp, please/)).toBeInTheDocument();
    // In the location's time: 6:05 pm in Toronto.
    expect(within(card).getByText(/4 Dec 2026, 6:05/)).toBeInTheDocument();
  });

  it("says when the guest left something out", () => {
    renderList({
      enquiries: [enquiry({ phone: null, budget: null, message: null })],
    });

    expect(screen.getAllByText("Not given")).toHaveLength(2);
    expect(screen.queryByText("Message")).not.toBeInTheDocument();
  });

  it("says who changed the status, even once they've left", () => {
    renderList({
      enquiries: [
        enquiry({
          status: "confirmed",
          changes: [
            {
              id: 1,
              to: "contacted",
              by: "Sam Host",
              at: "2026-12-05T15:00:00.000Z",
            },
            {
              id: 2,
              to: "confirmed",
              by: null,
              at: "2026-12-06T15:00:00.000Z",
            },
          ],
        }),
      ],
    });

    const history = screen.getByRole("list", { name: "History" });
    expect(
      within(history)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringMatching(/^Marked contacted by Sam Host, 5 Dec 2026, 10:00/),
      expect.stringMatching(
        /^Marked confirmed by a former member of staff, 6 Dec 2026, 10:00/,
      ),
    ]);
  });

  it("offers every other status, and posts the one seen with the one chosen", async () => {
    const posts: Record<string, FormDataEntryValue>[] = [];
    vi.mocked(changeEnquiryStatusAction).mockImplementation(
      async (_, data): Promise<EnquiryStatusState> => {
        posts.push(Object.fromEntries(data));
        return { enquiryId: ID, status: "contacted", message: null };
      },
    );
    const user = renderList();
    expect(
      screen.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Mark contacted", "Mark confirmed", "Close"]);

    await user.click(
      screen.getByRole("button", { name: "Mark contacted: Alex Doe" }),
    );

    expect(
      await screen.findByText("Enquiry marked contacted"),
    ).toBeInTheDocument();
    expect(posts).toEqual([{ enquiryId: ID, from: "new", to: "contacted" }]);
    expect(screen.getByRole("heading", { name: "Alex Doe" })).toHaveFocus();
  });

  it("says why a change couldn't be made", async () => {
    vi.mocked(changeEnquiryStatusAction).mockResolvedValue({
      enquiryId: ID,
      status: null,
      message: ENQUIRY_CHANGED_MESSAGE,
    });
    const user = renderList();

    await user.click(screen.getByRole("button", { name: "Close: Alex Doe" }));

    expect(
      await screen.findByText(ENQUIRY_CHANGED_MESSAGE),
    ).toBeInTheDocument();
  });

  it.each([
    [{}, /^No enquiries yet/],
    [{ status: "closed" as const }, "No closed enquiries."],
    [{ paged: true }, "No more enquiries."],
  ])("explains an empty list %j", (overrides, expected) => {
    renderList({ enquiries: [], ...overrides });

    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it("links to the next page and back to the first, keeping the status", () => {
    renderList({ status: "new", paged: true, next: `new_${ID}` });

    expect(screen.getByRole("link", { name: "First page" })).toHaveAttribute(
      "href",
      "/host/enquiries?status=new",
    );
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute(
      "href",
      `/host/enquiries?status=new&cursor=new_${ID}`,
    );
  });
});
