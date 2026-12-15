import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BASKET_EMPTY_MESSAGE,
  DISH_QUANTITY_MAX,
  DISH_QUANTITY_MESSAGE,
  PICKUP_TIME_UNAVAILABLE_MESSAGE,
} from "@/lib/orders";
import type {
  LocationId,
  PickupOptions,
  PlacedOrder,
  SavedGuestDetails,
} from "@/lib/types";

import type { OrderResult } from "./action-result";
import { ORDER_UNCERTAIN_MESSAGE, TIME_MISSING_MESSAGE } from "./checkout-form";
import { OrderFlow } from "./order-flow";
import { BASKET_STORAGE_KEY } from "./use-basket";

// The Server Actions; every test injects its own.
vi.mock("./actions", () => ({
  getPickupOptionsAction: vi.fn(),
  placeOrderAction: vi.fn(),
}));
vi.mock("@/features/booking/actions", () => ({
  getSavedGuestDetailsAction: vi.fn(),
}));

const options: PickupOptions = {
  today: "2026-12-16",
  days: [
    { date: "2026-12-16", times: ["20:00", "20:15"] },
    { date: "2026-12-17", times: ["17:00", "17:15"] },
  ],
};

const placed: PlacedOrder = {
  reference: "7K3Q9P",
  locationId: "downtown",
  date: "2026-12-16",
  time: "20:15",
  items: [{ id: "honey-tart", name: "Burnt honey tart", quantity: 1 }],
  guestName: "Alex Doe",
  guestEmail: "alex@example.com",
};

/** Puts dishes in the saved basket, as an earlier visit would have. */
function saveBasket(items: { id: string; quantity: number }[]) {
  window.localStorage.setItem(
    BASKET_STORAGE_KEY,
    JSON.stringify({ locationId: "downtown", items }),
  );
}

const oneTart = [{ id: "honey-tart", quantity: 1 }];

beforeEach(() => {
  // Stubbed, since newer versions of Node define their own, which is unset
  // and shadows the one jsdom has.
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
});

async function renderFlow({
  saved = null,
}: { saved?: SavedGuestDetails | null } = {}) {
  const user = userEvent.setup();
  const loadPickupOptions = vi.fn(
    // The parameter is what the assertions read.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    async (locationId: LocationId): Promise<OrderResult<PickupOptions>> => ({
      ok: true,
      value: options,
    }),
  );
  const placeOrder = vi.fn<
    (order: unknown) => Promise<OrderResult<PlacedOrder>>
  >(async () => ({ ok: true, value: placed }));
  const loadSavedDetails = async () => saved;
  const view = render(
    <OrderFlow
      loadPickupOptions={loadPickupOptions}
      placeOrder={placeOrder}
      loadSavedDetails={loadSavedDetails}
    />,
  );
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Day" })).toBeEnabled(),
  );
  return { user, loadPickupOptions, placeOrder, view };
}

type User = ReturnType<typeof userEvent.setup>;

const basket = () => screen.getByRole("region", { name: "Your basket" });
const dish = (name: string) =>
  screen.getByRole("heading", { level: 3, name }).closest("article")!;

async function chooseTime(user: User, name: string) {
  await user.click(screen.getByRole("combobox", { name: "Time" }));
  await user.click(await screen.findByRole("option", { name }));
}

async function fillGuest(user: User) {
  await user.type(screen.getByLabelText("Name"), "Alex Doe");
  await user.type(screen.getByLabelText("Email"), "alex@example.com");
  await user.type(screen.getByLabelText("Phone"), "416 555 0199");
}

const placeButton = () => screen.getByRole("button", { name: "Place order" });

describe("choosing dishes", () => {
  it("leaves out dishes only served in the restaurant", async () => {
    await renderFlow();

    expect(
      screen.getByRole("heading", { name: "Burnt honey tart" }),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { name: /prawns/i })).toBeNull();
  });

  it("shows each dish's dietary labels and allergens", async () => {
    await renderFlow();

    const tart = within(dish("Burnt honey tart"));
    expect(tart.getByText("Vegetarian")).toBeInTheDocument();
    expect(tart.getByText(/^Contains .*egg/)).toBeInTheDocument();
  });

  it("adds and removes dishes, keeping the keyboard's place", async () => {
    const { user } = await renderFlow();
    expect(basket()).toHaveTextContent("Nothing here yet.");

    const tart = within(dish("Burnt honey tart"));
    await user.click(
      tart.getByRole("button", { name: "Add Burnt honey tart" }),
    );
    const more = tart.getByRole("button", {
      name: "One more Burnt honey tart",
    });
    expect(more).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(within(basket()).getByText("2 dishes")).toBeInTheDocument();
    expect(
      screen.getByText("Burnt honey tart: 2 in your basket."),
    ).toBeInTheDocument();

    const inBasket = within(basket());
    await user.click(
      inBasket.getByRole("button", { name: "One fewer Burnt honey tart" }),
    );
    await user.click(
      inBasket.getByRole("button", { name: "Remove Burnt honey tart" }),
    );

    expect(basket()).toHaveTextContent("Nothing here yet.");
    expect(
      inBasket.getByRole("heading", { name: "Your basket" }),
    ).toHaveFocus();
  });

  it("stops at the most of one dish, and says so", async () => {
    saveBasket([{ id: "honey-tart", quantity: DISH_QUANTITY_MAX }]);
    const { user } = await renderFlow();

    const tart = within(dish("Burnt honey tart"));
    const more = tart.getByRole("button", {
      name: "One more Burnt honey tart",
    });
    expect(more).toHaveAttribute("aria-disabled", "true");
    expect(tart.getByText(DISH_QUANTITY_MESSAGE)).toBeInTheDocument();
    await user.click(more);

    expect(tart.getByText(String(DISH_QUANTITY_MAX))).toBeInTheDocument();
  });

  it("keeps the basket and the location for the next visit", async () => {
    const { user, view, loadPickupOptions } = await renderFlow();
    await user.click(screen.getByRole("radio", { name: "Riverside" }));
    await user.click(
      screen.getByRole("button", { name: "Add Burnt honey tart" }),
    );
    expect(loadPickupOptions).toHaveBeenLastCalledWith("riverside");
    view.unmount();

    await renderFlow();

    expect(screen.getByRole("radio", { name: "Riverside" })).toBeChecked();
    expect(within(basket()).getByText("Burnt honey tart")).toBeInTheDocument();
  });

  it("links to the basket only once there's something in it", async () => {
    const { user } = await renderFlow();
    expect(screen.queryByRole("link", { name: /View basket/ })).toBeNull();

    await user.click(
      screen.getByRole("button", { name: "Add Burnt honey tart" }),
    );

    expect(screen.getByRole("link", { name: /View basket/ })).toHaveAttribute(
      "href",
      "#basket",
    );
    expect(basket()).toHaveAttribute("id", "basket");
  });
});

describe("placing the order", () => {
  it("sends the basket, time and details, then shows the reference", async () => {
    saveBasket(oneTart);
    const { user, placeOrder } = await renderFlow();

    await chooseTime(user, "8:15 pm");
    await fillGuest(user);
    await user.type(
      screen.getByLabelText("Special requests (optional)"),
      "Nut allergy",
    );
    await user.click(placeButton());

    expect(placeOrder).toHaveBeenCalledWith({
      locationId: "downtown",
      items: oneTart,
      date: "2026-12-16",
      time: "20:15",
      guest: {
        name: "Alex Doe",
        email: "alex@example.com",
        phone: "416 555 0199",
        notes: "Nut allergy",
      },
    });
    expect(
      await screen.findByRole("heading", { name: "Order placed, Alex Doe" }),
    ).toHaveFocus();
    expect(screen.getByText("PU-7K3Q9P")).toBeInTheDocument();
    expect(screen.getByText("1 × Burnt honey tart")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Place another order" }),
    );
    expect(basket()).toHaveTextContent("Nothing here yet.");
  });

  it("asks for a dish before placing anything", async () => {
    const { user, placeOrder } = await renderFlow();
    await chooseTime(user, "8:00 pm");
    await fillGuest(user);

    await user.click(placeButton());

    expect(screen.getByRole("alert")).toHaveTextContent(BASKET_EMPTY_MESSAGE);
    expect(placeOrder).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: "Add Burnt honey tart" }),
    );
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
  });

  it("points at each missing detail, the pickup time first", async () => {
    saveBasket(oneTart);
    const { user, placeOrder } = await renderFlow();

    await user.click(placeButton());

    const time = screen.getByRole("combobox", { name: "Time" });
    expect(time).toHaveFocus();
    expect(time).toHaveAccessibleDescription(TIME_MISSING_MESSAGE);
    for (const label of ["Name", "Email", "Phone"]) {
      expect(screen.getByLabelText(label)).toBeInvalid();
    }
    expect(placeOrder).not.toHaveBeenCalled();
  });

  it("loads the times again when the chosen one fills up", async () => {
    saveBasket(oneTart);
    const { user, placeOrder, loadPickupOptions } = await renderFlow();
    placeOrder.mockResolvedValueOnce({
      ok: false,
      error: "time-unavailable",
      message: PICKUP_TIME_UNAVAILABLE_MESSAGE,
    });
    loadPickupOptions.mockResolvedValueOnce({
      ok: true,
      value: {
        ...options,
        days: [{ date: "2026-12-16", times: ["20:15"] }],
      },
    });
    await chooseTime(user, "8:00 pm");
    await fillGuest(user);

    await user.click(placeButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      PICKUP_TIME_UNAVAILABLE_MESSAGE,
    );
    expect(loadPickupOptions).toHaveBeenCalledTimes(2);
    // What was typed and chosen is still there to try again with.
    expect(screen.getByLabelText("Name")).toHaveValue("Alex Doe");
    expect(within(basket()).getByText("1 dish")).toBeInTheDocument();
    const time = screen.getByRole("combobox", { name: "Time" });
    await waitFor(() => expect(time).toBeEnabled());
    await user.click(time);
    expect(screen.queryByRole("option", { name: "8:00 pm" })).toBeNull();
  });

  it("doesn't say an order failed when it may have gone through", async () => {
    saveBasket(oneTart);
    const { user, placeOrder } = await renderFlow();
    placeOrder.mockRejectedValueOnce(new Error("connection lost"));
    await chooseTime(user, "8:00 pm");
    await fillGuest(user);

    await user.click(placeButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      ORDER_UNCERTAIN_MESSAGE,
    );
    expect(placeButton()).toBeEnabled();
  });

  it("places one order however often the button is pressed", async () => {
    saveBasket(oneTart);
    const { user, placeOrder } = await renderFlow();
    let finish!: (result: OrderResult<PlacedOrder>) => void;
    placeOrder.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await chooseTime(user, "8:15 pm");
    await fillGuest(user);

    await user.dblClick(placeButton());

    expect(
      screen.getByRole("button", { name: "Placing your order…" }),
    ).toBeDisabled();
    expect(placeOrder).toHaveBeenCalledOnce();
    await act(async () => finish({ ok: true, value: placed }));
  });
});

describe("pickup times", () => {
  it("drops a time the newly chosen day doesn't have", async () => {
    const { user } = await renderFlow();
    await chooseTime(user, "8:15 pm");

    await user.click(screen.getByRole("combobox", { name: "Day" }));
    await user.click(
      await screen.findByRole("option", { name: "Tomorrow, Thu 17 Dec" }),
    );

    expect(screen.getByRole("combobox", { name: "Time" })).toHaveTextContent(
      "Choose a time",
    );
  });

  it("says when a location has none left", async () => {
    const { user, loadPickupOptions } = await renderFlow();
    loadPickupOptions.mockResolvedValueOnce({
      ok: true,
      value: { today: "2026-12-16", days: [] },
    });

    await user.click(screen.getByRole("radio", { name: "Old Town" }));

    expect(
      await screen.findByText(
        "No pickup times left at Old Town. Try another location.",
      ),
    ).toBeInTheDocument();
  });

  it("offers to try again when they can't be loaded", async () => {
    const { user, loadPickupOptions } = await renderFlow();
    loadPickupOptions.mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getByRole("radio", { name: "Old Town" }));

    await user.click(await screen.findByRole("button", { name: "Try again" }));

    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Day" })).toBeEnabled(),
    );
  });
});

describe("a signed-in guest", () => {
  it("has their details filled in", async () => {
    await renderFlow({
      saved: {
        name: "Alex Doe",
        email: "alex@example.com",
        phone: "416 555 0199",
      },
    });

    await waitFor(() =>
      expect(screen.getByLabelText("Email")).toHaveValue("alex@example.com"),
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Alex Doe");
    expect(screen.getByLabelText("Phone")).toHaveValue("416 555 0199");
  });
});
