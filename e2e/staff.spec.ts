import { expect, test, type Page, type TestInfo } from "@playwright/test";
import postgres from "postgres";

import { TOO_LATE_FOR_WALK_IN_MESSAGE } from "@/lib/host/rules";

import { asOwnClient } from "./helpers";

test.beforeEach(asOwnClient);

/**
 * A staff account in the server's database. CI creates it with
 * `pnpm staff:create` and sets these variables; without them (no local
 * PostgreSQL) the tests that sign in are skipped.
 */
const account = {
  email: process.env.E2E_STAFF_EMAIL ?? "",
  password: process.env.E2E_STAFF_PASSWORD ?? "",
  name: process.env.E2E_STAFF_NAME ?? "",
};
const needsAccount = () =>
  test.skip(!account.email, "Needs a staff account in PostgreSQL (see CI).");

// The form posts to a Server Action, so it works even before hydration.
async function signIn(page: Page, email: string, password: string) {
  const main = page.getByRole("main");
  await main.getByLabel("Email").fill(email);
  await main.getByLabel("Password").fill(password);
  await main.getByRole("button", { name: "Sign in" }).click();
}

test.describe("staff sign-in", () => {
  test("the dashboard sends visitors without a session to sign in", async ({
    page,
  }) => {
    await page.goto("/host");

    await expect(page).toHaveURL(/\/staff\/sign-in$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Staff sign in" }),
    ).toBeVisible();
  });

  test("sign-in points guests to managing their booking instead", async ({
    page,
  }) => {
    await page.goto("/staff/sign-in");

    await expect(
      page.getByRole("main").getByRole("link", { name: "manage your booking" }),
    ).toHaveAttribute("href", "/manage-booking");
  });

  test("the footer links to staff sign-in", async ({ page }) => {
    await page.goto("/");

    await page
      .getByRole("navigation", { name: "Footer" })
      .getByRole("link", { name: "Staff sign in" })
      .click();

    await expect(page).toHaveURL(/\/staff\/sign-in$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Staff sign in" }),
    ).toBeVisible();
  });

  test("a wrong password is refused, keeping the email", async ({ page }) => {
    needsAccount();
    await page.goto("/staff/sign-in");

    await signIn(page, account.email, "not the password");

    const main = page.getByRole("main");
    await expect(main.getByRole("alert")).toHaveText(
      "That email and password don't match a staff account.",
    );
    await expect(main.getByLabel("Email")).toHaveValue(account.email);
    await expect(page).toHaveURL(/\/staff\/sign-in$/);
  });

  test("staff sign in to the dashboard and sign out again", async ({
    page,
  }) => {
    needsAccount();
    await page.goto("/staff/sign-in");

    await signIn(page, account.email, account.password);

    await expect(page).toHaveURL(/\/host$/);
    await expect(page.getByText(`Signed in as ${account.name}`)).toBeVisible();
    // Today at the default location. The e2e database has no bookings
    // (bookings go to the in-memory mock), so the sheet is empty.
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { level: 2, name: /^Downtown · / }),
    ).toBeVisible();
    await expect(main.getByText("Today", { exact: true })).toBeVisible();
    await expect(main.getByText("No bookings for this day yet.")).toBeVisible();

    await main
      .getByRole("navigation", { name: "Locations" })
      .getByRole("link", { name: "Riverside" })
      .click();
    await expect(page).toHaveURL(/\/host\?location=riverside&date=/);
    await expect(
      main.getByRole("heading", { level: 2, name: /^Riverside · / }),
    ).toBeVisible();
    await main.getByRole("link", { name: "Next day" }).click();
    await expect(main.getByRole("link", { name: "Today" })).toBeVisible();

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/staff\/sign-in$/);

    await page.goto("/host");
    await expect(page).toHaveURL(/\/staff\/sign-in$/);
  });

  test("hosts seat a walk-in and remove it again", async ({
    page,
  }, testInfo) => {
    needsAccount();
    // Each browser project runs this against the same database at once,
    // and a retry mustn't find the walk-in a failed attempt left behind.
    const name = `E2E ${testInfo.project.name} ${testInfo.retry}`;
    await page.goto("/staff/sign-in");
    await signIn(page, account.email, account.password);
    await expect(page).toHaveURL(/\/host$/);

    // Old Town, so the other test still finds Downtown empty. The form is
    // server-rendered, so what's typed before hydration is kept.
    await page.goto("/host?location=old-town");
    const main = page.getByRole("main");
    const walkIns = main.getByRole("region", { name: "Seat a walk-in" });
    await walkIns.getByLabel(/Name/).fill(name);
    await walkIns.getByRole("button", { name: "Seat walk-in" }).click();

    const outcome = walkIns.getByRole("status").or(walkIns.getByRole("alert"));
    await expect(outcome).toBeVisible();
    test.skip(
      (await outcome.textContent()) === TOO_LATE_FOR_WALK_IN_MESSAGE,
      "Too close to midnight at the location to seat a walk-in.",
    );
    await expect(outcome).toHaveText(/^Seated at T\d+ until /);

    const removeButton = { name: `Remove ${name}` };
    const remove = main.getByRole("button", removeButton);
    await expect(remove).toHaveCount(1);
    // `has` is matched inside each row, so it can't start from `main`.
    const row = main
      .getByRole("row")
      .filter({ has: page.getByRole("button", removeButton) });
    await expect(row.getByText("Seated", { exact: true })).toBeVisible();
    await expect(row.getByText("Walk-in", { exact: true })).toBeVisible();

    await remove.click();
    await expect(remove).toHaveCount(0);
  });
});

test.describe("guest profiles", () => {
  test("a guest profile needs a staff session", async ({ page }) => {
    await page.goto("/host/guests/0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60");

    await expect(page).toHaveURL(/\/staff\/sign-in/);
  });

  /**
   * Puts a confirmed booking in the server's database for this browser
   * project alone (bookings made in the e2e app go to the in-memory mock),
   * on a far-off day at Riverside that no other test shows.
   */
  async function bookingInDatabase(testInfo: TestInfo) {
    const project = testInfo.config.projects.findIndex(
      (candidate) => candidate.name === testInfo.project.name,
    );
    const date = `2031-01-${String(10 + project).padStart(2, "0")}`;
    const email = `e2e-profile-${testInfo.project.name}@example.com`;
    const reference =
      `E2E${String(project)}${String(testInfo.retry)}${Date.now().toString(36).slice(-4)}`.toUpperCase();
    const sql = postgres(process.env.DATABASE_URL ?? "", {
      onnotice: () => {},
    });
    try {
      // A retry starts from a clean day, and a guest with no tags or notes.
      await sql`delete from guest_profiles where email = ${email}`;
      await sql`delete from bookings where location_id = 'riverside' and service_date = ${date}`;
      await sql`
        insert into bookings (location_id, table_id, service_date, start_time,
          end_time, party_size, status, reference, guest_name, guest_email,
          guest_phone, confirmed_at)
        select 'riverside', id, ${date}, '19:00', '21:00', 4, 'confirmed',
          ${reference}, 'Robin Profile', ${email}, '416 555 0123', now()
        from dining_tables where location_id = 'riverside'
        order by label limit 1`;
    } finally {
      await sql.end();
    }
    return { date, email };
  }

  test("staff open a guest's profile from the day sheet, and tag it and add a note", async ({
    page,
  }, testInfo) => {
    needsAccount();
    const { date, email } = await bookingInDatabase(testInfo);
    await page.goto("/staff/sign-in");
    await signIn(page, account.email, account.password);
    await expect(page).toHaveURL(/\/host$/);

    await page.goto(`/host?location=riverside&date=${date}`);
    const main = page.getByRole("main");
    await main.getByRole("link", { name: "Robin Profile" }).click();

    await expect(page).toHaveURL(/\/host\/guests\/[0-9a-f-]{36}$/);
    await expect(
      main.getByRole("heading", { level: 2, name: "Robin Profile" }),
    ).toBeVisible();
    await expect(main.getByRole("link", { name: email })).toBeVisible();
    await expect(
      main.getByRole("link", { name: "416 555 0123" }),
    ).toBeVisible();
    await expect(main.getByText("1 booking, newest first.")).toBeVisible();
    await expect(
      main.getByRole("heading", { level: 3, name: /· Riverside$/ }),
    ).toBeVisible();

    // Tags and notes, which only staff see.
    const vip = main.getByRole("button", { name: "VIP" });
    await expect(vip).toHaveAttribute("aria-pressed", "false");
    await vip.click();
    await expect(vip).toHaveAttribute("aria-pressed", "true");
    await expect(
      main.getByText(`VIP: added by ${account.name}`, { exact: false }),
    ).toBeVisible();

    await main.getByLabel("Add a note").fill("Celebrating an anniversary.");
    await main.getByRole("button", { name: "Add note" }).click();
    const notes = main.getByRole("list", { name: "Notes" });
    await expect(notes.getByText("Celebrating an anniversary.")).toBeVisible();
    await expect(main.getByLabel("Add a note")).toHaveValue("");
    await notes
      .getByRole("button", { name: /^Delete your note from / })
      .click();
    await expect(main.getByText("No notes yet.")).toBeVisible();

    // The day sheet now shows the tag beside the guest.
    await page.goto(`/host?location=riverside&date=${date}`);
    const row = main.getByRole("row", { name: /Robin Profile/ });
    await expect(row.getByText("VIP", { exact: true })).toBeVisible();
    await expect(row.getByText("First visit", { exact: true })).toBeVisible();

    await page.goto("/host/guests/0b5c6a3e-2f1d-4c8b-9e7a-1d2c3b4a5f60");
    await expect(
      page.getByRole("heading", { name: "No such guest" }),
    ).toBeVisible();
  });
});

test.describe("guest directory", () => {
  test("the directory needs a staff session", async ({ page }) => {
    await page.goto("/host/guests?q=robin");

    await expect(page).toHaveURL(/\/staff\/sign-in/);
  });

  /**
   * Puts a guest in the server's database for this browser project and
   * test (bookings made in the e2e app go to the in-memory mock), on a
   * far-off day at Riverside that no other test shows.
   */
  async function guestInDatabase(testInfo: TestInfo, kind: "js" | "no-js") {
    const project = testInfo.config.projects.findIndex(
      (candidate) => candidate.name === testInfo.project.name,
    );
    const day = 10 + project + (kind === "js" ? 0 : 5);
    const date = `2031-02-${String(day).padStart(2, "0")}`;
    const email = `e2e-directory-${kind}-${testInfo.project.name}@example.com`;
    // A reference the search recognises: six letters and digits from
    // the booking alphabet.
    const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    const reference = Array.from(
      { length: 6 },
      () => alphabet[Math.floor(Math.random() * alphabet.length)],
    ).join("");
    const sql = postgres(process.env.DATABASE_URL ?? "", {
      onnotice: () => {},
    });
    try {
      await sql`delete from guest_profiles where email = ${email}`;
      await sql`delete from bookings where location_id = 'riverside' and service_date = ${date}`;
      await sql`
        insert into bookings (location_id, table_id, service_date, start_time,
          end_time, party_size, status, reference, guest_name, guest_email,
          guest_phone, confirmed_at)
        select 'riverside', id, ${date}, '19:00', '21:00', 2, 'confirmed',
          ${reference}, 'Quinn Directory', ${email}, '416 555 0177', now()
        from dining_tables where location_id = 'riverside'
        order by label limit 1`;
    } finally {
      await sql.end();
    }
    return { email, reference };
  }

  test("staff find a guest by a misspelt name, and by booking reference", async ({
    page,
  }, testInfo) => {
    needsAccount();
    const { email, reference } = await guestInDatabase(testInfo, "js");
    await page.goto("/staff/sign-in");
    await signIn(page, account.email, account.password);
    await expect(page).toHaveURL(/\/host$/);

    const main = page.getByRole("main");
    await main.getByRole("link", { name: "Guests", exact: true }).click();
    await expect(page).toHaveURL(/\/host\/guests$/);
    await expect(
      main.getByRole("heading", { level: 1, name: "Guests" }),
    ).toBeVisible();

    const field = main.getByRole("searchbox", { name: "Search guests" });
    await field.fill("quin directry");
    await field.press("Enter");
    await expect(page).toHaveURL(/\?q=quin\+directry$/);
    await expect(
      main.getByRole("heading", { name: "Guests matching “quin directry”" }),
    ).toBeVisible();
    // The form stays as it was: the search is still in the field.
    await expect(field).toHaveValue("quin directry");
    const row = main.getByRole("row").filter({ hasText: email });
    await expect(row.getByText(/, 7:00 pm$/)).toBeVisible();

    // Phone numbers match by their digits.
    await field.fill("555-0177");
    await field.press("Enter");
    await expect(page).toHaveURL(/\?q=555-0177$/);
    await expect(
      main.getByRole("heading", { name: "Guests matching “555-0177”" }),
    ).toBeVisible();
    await expect(row).toBeVisible();

    await field.fill(`hw-${reference.toLowerCase()}`);
    await field.press("Enter");
    await expect(page).toHaveURL(/\/host\/guests\/[0-9a-f-]{36}$/);
    await expect(
      main.getByRole("heading", { level: 2, name: "Quinn Directory" }),
    ).toBeVisible();
    await expect(main.getByRole("link", { name: email })).toBeVisible();
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("the search is a plain GET form, answered by the server", async ({
      browser,
      page,
    }, testInfo) => {
      needsAccount();
      const { email } = await guestInDatabase(testInfo, "no-js");

      // Signing in needs JavaScript, so a browser with it does that part.
      const signedIn = await browser.newContext({ javaScriptEnabled: true });
      const signInPage = await signedIn.newPage();
      await asOwnClient({ page: signInPage }, testInfo);
      await signInPage.goto("/staff/sign-in");
      await signIn(signInPage, account.email, account.password);
      await expect(signInPage).toHaveURL(/\/host$/);
      await page.context().addCookies(await signedIn.cookies());
      await signedIn.close();

      await page.goto("/host/guests");
      const main = page.getByRole("main");
      await main
        .getByRole("searchbox", { name: "Search guests" })
        .fill("Quinn Directory");
      await main.getByRole("button", { name: "Search" }).click();

      await expect(page).toHaveURL(/\/host\/guests\?q=Quinn\+Directory$/);
      // The server renders the matching guests into the response. They
      // stream in behind <Suspense>, so it takes the page's inline script
      // to swap them in for the fallback, as on every dynamic page here;
      // without scripts they are in the HTML but hidden.
      await expect.poll(() => page.content()).toContain(email);
    });
  });
});

/** The manager account CI creates alongside the host's. */
const manager = {
  email: process.env.E2E_MANAGER_EMAIL ?? "",
  password: process.env.E2E_MANAGER_PASSWORD ?? "",
  name: process.env.E2E_MANAGER_NAME ?? "",
};

test.describe("manager insights", () => {
  test("a host isn't offered insights, and is refused them", async ({
    page,
  }) => {
    needsAccount();
    await page.goto("/staff/sign-in");
    await signIn(page, account.email, account.password);
    await expect(page).toHaveURL(/\/host$/);
    const main = page.getByRole("main");
    await expect(main.getByText(`Signed in as ${account.name}`)).toBeVisible();
    await expect(main.getByRole("link", { name: "Insights" })).toHaveCount(0);

    await page.goto("/host/insights");

    await expect(
      main.getByRole("heading", { level: 2, name: "Managers only" }),
    ).toBeVisible();
    await expect(main.getByText("Covers", { exact: true })).toHaveCount(0);
    await main.getByRole("link", { name: "Back to the day sheet" }).click();
    await expect(page).toHaveURL(/\/host$/);
  });

  test("a manager sees a location's insights and picks the range", async ({
    page,
  }) => {
    test.skip(
      !manager.email,
      "Needs a manager account in PostgreSQL (see CI).",
    );
    await page.goto("/staff/sign-in");
    await signIn(page, manager.email, manager.password);
    await expect(page).toHaveURL(/\/host$/);
    const main = page.getByRole("main");

    await main.getByRole("link", { name: "Insights" }).click();
    await expect(page).toHaveURL(/\/host\/insights$/);
    // The last 28 days at Downtown, by default.
    await expect(
      main.getByRole("heading", { level: 2, name: /^Downtown · / }),
    ).toBeVisible();
    for (const label of [
      "Covers",
      "Bookings",
      "Walk-ins",
      "No-show rate",
      "Cancellation rate",
      "Median lead time",
    ]) {
      await expect(
        main.getByRole("term").getByText(label, { exact: true }),
      ).toBeVisible();
    }
    for (const chart of [
      "Covers per day",
      "Parties by day of the week",
      "Parties by start time",
    ]) {
      await expect(main.getByRole("region", { name: chart })).toBeVisible();
    }

    // Another location keeps the range; a preset keeps the location.
    await main
      .getByRole("navigation", { name: "Locations" })
      .getByRole("link", { name: "Old Town" })
      .click();
    await expect(page).toHaveURL(/\?location=old-town&from=.+&to=.+$/);
    await expect(
      main.getByRole("heading", { level: 2, name: /^Old Town · / }),
    ).toBeVisible();
    await main
      .getByRole("navigation", { name: "Ranges" })
      .getByRole("link", { name: "Last 7 days" })
      .click();
    await expect(
      main
        .getByRole("navigation", { name: "Ranges" })
        .getByRole("link", { name: "Last 7 days" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page).toHaveURL(/location=old-town/);

    // A backwards range is refused, saying why.
    await page.goto(
      "/host/insights?location=old-town&from=2026-02-02&to=2026-02-01",
    );
    await expect(main.getByRole("alert")).toHaveText(
      "The start date must be on or before the end date. Showing the last 28 days instead.",
    );
  });
});
