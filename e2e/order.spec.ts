import { expect, test, type Page, type TestInfo } from "@playwright/test";
import postgres from "postgres";

import { BASKET_EMPTY_MESSAGE, ORDER_NOT_FOUND_MESSAGE } from "@/lib/orders";

import { asOwnClient } from "./helpers";

test.beforeEach(asOwnClient);

/*
 * Orders have no in-memory service, so placing one and the staff page need
 * the server's database. CI's e2e job has PostgreSQL; without it these
 * tests are skipped, apart from those that never reach the database.
 */
const databaseUrl = process.env.DATABASE_URL;
const needsDatabase = () =>
  test.skip(!databaseUrl, "Needs PostgreSQL (see CI).");

/** A staff account in that database (see e2e/staff.spec.ts). */
const account = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
  name: process.env.E2E_STAFF_NAME ?? "",
};

/** Runs `query` on the server's database. */
async function withDatabase<T>(query: (sql: postgres.Sql) => Promise<T>) {
  const sql = postgres(databaseUrl ?? "", { onnotice: () => {} });
  try {
    return await query(sql);
  } finally {
    await sql.end();
  }
}

/**
 * An email for this project and attempt alone: the browser projects run at
 * once against one database. Orders made with it go when the test ends.
 */
const emailFor = (testInfo: TestInfo) =>
  `e2e-order-${testInfo.testId}-${testInfo.retry}@example.com`;

test.afterEach(async ({}, testInfo) => {
  if (!databaseUrl) return;
  // Their dishes, moves and emails go with them.
  await withDatabase(
    (sql) => sql`delete from orders where guest_email = ${emailFor(testInfo)}`,
  );
});

const basketOn = (page: Page) =>
  page.getByRole("region", { name: "Your basket" });

test.describe("ordering for pickup", () => {
  test("the basket survives a reload, and stays a tap away on small screens", async ({
    page,
  }) => {
    await page.goto("/order");
    await page.getByRole("radio", { name: "Riverside" }).click();
    await page.getByRole("button", { name: "Add Burnt honey tart" }).click();
    await page
      .getByRole("button", { name: "One more Burnt honey tart" })
      .first()
      .click();
    await expect(basketOn(page).getByText("2 dishes")).toBeVisible();

    await page.reload();

    await expect(basketOn(page).getByText("Burnt honey tart")).toBeVisible();
    await expect(basketOn(page).getByText("2 dishes")).toBeVisible();
    await expect(page.getByRole("radio", { name: "Riverside" })).toBeChecked();

    // Beside the menu on wide screens; behind this link on the others.
    const viewBasket = page.getByRole("link", { name: "View basket" });
    if (test.info().project.name === "desktop") {
      await expect(viewBasket).toBeHidden();
    } else {
      await expect(viewBasket).toBeInViewport();
      await viewBasket.click();
    }
    await expect(
      basketOn(page).getByRole("heading", { name: "Your basket" }),
    ).toBeInViewport();
  });

  test("an empty basket is refused, saying why", async ({ page }) => {
    await page.goto("/order");

    await page.getByRole("button", { name: "Place order" }).click();

    const form = page.getByRole("form", { name: "Pickup details" });
    await expect(form.getByRole("alert")).toHaveText(BASKET_EMPTY_MESSAGE);
    await expect(form.getByText("Enter your name.")).toBeVisible();
  });

  test("a guest orders, and gets a reference and an email", async ({
    page,
  }, testInfo) => {
    needsDatabase();
    const email = emailFor(testInfo);
    await page.goto("/order");
    await page.getByRole("radio", { name: "Old Town" }).click();
    for (const dish of ["Hearth bread", "Burnt honey tart"]) {
      await page.getByRole("button", { name: `Add ${dish}` }).click();
    }
    await basketOn(page)
      .getByRole("button", { name: "One more Hearth bread" })
      .click();
    await basketOn(page)
      .getByRole("link", { name: "Choose a pickup time" })
      .click();

    const form = page.getByRole("form", { name: "Pickup details" });
    await expect(form).toBeInViewport();
    await expect(form.getByText("Collecting from Old Town.")).toBeVisible();
    // The last day offered, whatever the time is now.
    await form.getByRole("combobox", { name: "Day" }).click();
    await page.getByRole("option").last().click();
    await form.getByRole("combobox", { name: "Time" }).click();
    await page.getByRole("option").first().click();
    await form.getByLabel("Name").fill("Robin Order");
    await form.getByLabel("Email").fill(email);
    await form.getByLabel("Phone").fill("416 555 0123");
    await form.getByLabel("Special requests").fill("Nut allergy");
    await form.getByRole("button", { name: "Place order" }).click();

    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", {
        level: 1,
        name: "Order placed, Robin Order",
      }),
    ).toBeFocused();
    await expect(main.getByText("Hearthwick Old Town")).toBeVisible();
    await expect(main.getByText("2 × Hearth bread")).toBeVisible();
    const shown = await main.getByText(/^PU-[A-Z0-9]{6}$/).textContent();

    const [order] = await withDatabase(
      (sql) => sql`
        select reference, notes, status,
          (select count(*)::int from order_items where order_id = orders.id) as dishes,
          (select string_agg(kind::text, ',') from email_outbox
            where order_id = orders.id and recipient = ${email}) as emails
        from orders where guest_email = ${email}`,
    );
    expect(order).toEqual({
      reference: shown?.replace("PU-", ""),
      notes: "Nut allergy",
      status: "placed",
      dishes: 2,
      emails: "order_confirmed",
    });

    // The basket is used up, on this visit and the next.
    await page.reload();
    await expect(basketOn(page).getByText("Nothing here yet.")).toBeVisible();
  });

  test("a guest finds their order from its confirmation, and cancels it", async ({
    page,
  }, testInfo) => {
    needsDatabase();
    const email = emailFor(testInfo);
    await page.goto("/order");
    await page.getByRole("radio", { name: "Downtown" }).click();
    await page.getByRole("button", { name: "Add Hearth bread" }).click();
    const form = page.getByRole("form", { name: "Pickup details" });
    // The last day offered, so it's never too late to cancel.
    await form.getByRole("combobox", { name: "Day" }).click();
    await page.getByRole("option").last().click();
    await form.getByRole("combobox", { name: "Time" }).click();
    await page.getByRole("option").last().click();
    await form.getByLabel("Name").fill("Robin Order");
    await form.getByLabel("Email").fill(email);
    await form.getByLabel("Phone").fill("416 555 0123");
    await form.getByRole("button", { name: "Place order" }).click();

    const main = page.getByRole("main");
    const reference = await main.getByText(/^PU-[A-Z0-9]{6}$/).innerText();
    await main.getByRole("link", { name: "Manage this order" }).click();
    await expect(page).toHaveURL(/\/manage-order\?reference=[A-Z0-9]{6}$/);
    await expect(main.getByLabel("Order reference")).toHaveValue(
      reference.slice(3),
    );

    await main.getByLabel("Email").fill("someone.else@example.com");
    await main.getByRole("button", { name: "Find order" }).click();
    await expect(main.getByRole("alert")).toHaveText(ORDER_NOT_FOUND_MESSAGE);

    await main.getByLabel("Email").fill(email.toUpperCase());
    await main.getByRole("button", { name: "Find order" }).click();
    await expect(
      main.getByRole("heading", { name: `Order ${reference}` }),
    ).toBeFocused();
    await expect(main.getByText("1 × Hearth bread")).toBeVisible();

    await main.getByRole("button", { name: "Cancel order" }).click();
    await main.getByRole("button", { name: "Yes, cancel order" }).click();
    await expect(
      main.getByText("Your order has been cancelled."),
    ).toBeVisible();
    await expect(main.getByRole("link", { name: "Order again" })).toBeVisible();

    const [row] = await withDatabase(
      (sql) => sql`
        select status,
          (select bool_and(by_guest) from order_moves
            where order_id = orders.id) as by_guest,
          (select count(*)::int from email_outbox
            where order_id = orders.id and kind = 'order_cancelled') as emails
        from orders where guest_email = ${email}`,
    );
    expect(row).toEqual({ status: "cancelled", by_guest: true, emails: 1 });
  });

  test("fits the viewport without horizontal scrolling", async ({ page }) => {
    await page.goto("/order");
    await page.getByRole("button", { name: "Add Hearth bread" }).click();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBe(0);
  });
});

test.describe("staff orders page", () => {
  test("needs a staff session", async ({ page }) => {
    await page.goto("/host/orders");

    await expect(page).toHaveURL(/\/staff\/sign-in$/);
  });

  /** Puts two orders for today at Riverside in the server's database. */
  function ordersInDatabase(email: string) {
    const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    const reference = () =>
      Array.from(
        { length: 6 },
        () => alphabet[Math.floor(Math.random() * alphabet.length)],
      ).join("");
    const [collected, cancelled] = [reference(), reference()];
    return withDatabase(async (sql) => {
      const [{ date }] = await sql<{ date: string }[]>`
        select (now() at time zone timezone)::date::text as date
        from locations where id = 'riverside'`;
      for (const [code, name] of [
        [collected, "Robin Collects"],
        [cancelled, "Quinn Cancels"],
      ]) {
        await sql`
          with placed as (
            insert into orders (location_id, reference, pickup_date,
              pickup_time, guest_name, guest_email, guest_phone)
            values ('riverside', ${code}, ${date}, '18:00', ${name},
              ${email}, '416 555 0123')
            returning id)
          insert into order_items (order_id, menu_item_id, name, quantity)
          select id, 'honey-tart', 'Burnt honey tart', 2 from placed`;
      }
      return { date, collected, cancelled };
    });
  }

  test("staff mark an order ready and collected, and cancel another", async ({
    page,
  }, testInfo) => {
    test.skip(!account.email, "Needs a staff account in PostgreSQL (see CI).");
    const email = emailFor(testInfo);
    const { date, collected, cancelled } = await ordersInDatabase(email);

    await page.goto("/staff/sign-in");
    const main = page.getByRole("main");
    await main.getByLabel("Email").fill(account.email);
    await main.getByLabel("Password").fill(account.password);
    await main.getByRole("button", { name: "Sign in" }).click();
    await main.getByRole("link", { name: "Orders", exact: true }).click();
    await expect(page).toHaveURL(/\/host\/orders$/);
    await expect(
      main.getByRole("heading", { level: 1, name: "Pickup orders" }),
    ).toBeVisible();
    // The location links stay on the orders page.
    await main
      .getByRole("navigation", { name: "Locations" })
      .getByRole("link", { name: "Riverside" })
      .click();
    await expect(page).toHaveURL(/\/host\/orders\?location=riverside&date=/);
    await page.goto(`/host/orders?location=riverside&date=${date}`);

    const order = main.getByRole("article", { name: `Order PU-${collected}` });
    await expect(order.getByText("2 × Burnt honey tart")).toBeVisible();
    await order.getByRole("button", { name: /^Mark ready/ }).click();
    await expect(order.getByText(`Ready by ${account.name}`)).toBeVisible();
    await order.getByRole("button", { name: /^Mark collected/ }).click();
    await expect(order.getByText(`Collected by ${account.name}`)).toBeVisible();
    await expect(order.getByRole("button")).toHaveCount(0);

    const other = main.getByRole("article", { name: `Order PU-${cancelled}` });
    await other.getByRole("button", { name: /^Cancel/ }).click();
    await other.getByRole("button", { name: "Cancel order" }).click();
    await expect(other.getByText(`Cancelled by ${account.name}`)).toBeVisible();

    const emails = await withDatabase(
      (sql) => sql`select kind from email_outbox where recipient = ${email}`,
    );
    expect(emails.map(({ kind }) => kind)).toEqual(["order_cancelled"]);
  });
});
