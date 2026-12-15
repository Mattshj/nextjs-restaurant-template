@AGENTS.md

# Hearthwick

Website and booking platform for **Hearthwick**, a fictional multi-location restaurant group: a concept project by MapleCatch Solutions. It is a portfolio piece, so code quality, tests and git history are part of the deliverable.

The long-term goal is real engineering depth: a booking engine that handles many concurrent users, a host dashboard, CRM and analytics. See [docs/architecture/c4.md](docs/architecture/c4.md) for the target architecture. Today the project has the foundation, the homepage UI and online booking: guests find a time, hold a table, give their details and get a booking reference, then change or cancel the booking at `/manage-booking` with that reference and their email, through Server Actions backed by PostgreSQL, and are emailed each time, and reminded the day before (a background worker sends them from an outbox). Staff sign in at `/staff/sign-in` to the host dashboard at `/host`, which lists a location's bookings for a day; on today's sheet, hosts mark guests seated or no-shows and seat walk-ins. Managers also see insights at `/host/insights` (covers, no-show and cancellation rates, lead time, busiest days and hours). Beside each guest, badges from their profile say what to act on (allergy, accessibility needs, do not book), which visit this is and any past no-shows. All staff can search every guest at `/host/guests`. Each guest's name links to their profile at `/host/guests/[id]` (the CRM): contact details, visits, no-shows, staff tags (VIP, allergy, do not book…) and notes, and their bookings with each one's history. The menu is at `/menu`, with diet and allergen filters kept in the URL. Guests order from it for pickup at `/order` (a basket, a pickup day and time, their details), pay when they collect, and get a reference; staff work through a day's orders at `/host/orders`. Guests ask about private events with the form at `/private-dining`; staff read the enquiries at `/host/enquiries` and mark how far each has got. Guests can optionally create an account at `/sign-up`, confirm their email from a link, and sign in at `/sign-in` to `/account`, a dashboard with their next booking, a few counts and the bookings made with their email under tabs, where they change or cancel upcoming ones, add them to a calendar, book again and see each one's history. They manage the account and their preferences (reminder emails, usual party size, favourite location) at `/account/settings` and reset a forgotten password at `/forgot-password`.

## Stack and commands

- Next.js 16 (App Router, Cache Components, Partial Prefetching), React 19, TypeScript strict
- Tailwind CSS v4 (CSS-first config in `app/globals.css`), shadcn/ui (Radix base)
- Node 24 LTS (`.nvmrc`), pnpm (version pinned in `package.json`)
- PostgreSQL 16 with Drizzle ORM (`lib/db/`), SQL migrations in `drizzle/`
- Better Auth for staff sign-in (`lib/auth/`) and, as a separate instance, guest accounts (`lib/accounts/`): email and password, database sessions
- Vitest + React Testing Library (unit and component tests), Vitest integration tests against a real test database (`*.integration.test.ts`), Playwright (`e2e/`, smoke tests)

| Task              | Command                                                                       |
| ----------------- | ----------------------------------------------------------------------------- |
| Dev server        | `pnpm dev`                                                                    |
| Lint              | `pnpm lint`                                                                   |
| Format            | `pnpm format` / `pnpm format:check`                                           |
| Typecheck         | `pnpm typecheck` (generates Next.js route types first)                        |
| Unit tests        | `pnpm test`                                                                   |
| Integration tests | `pnpm test:integration` (needs `TEST_DATABASE_URL`)                           |
| Local database    | `pnpm db:local` (PostgreSQL on port 5433, writes `.env.local`; leave running) |
| DB migrations     | `pnpm db:generate --name <change>`, `pnpm db:migrate`                         |
| Seed data         | `pnpm db:seed`                                                                |
| Staff account     | `STAFF_PASSWORD=… pnpm staff:create --name --email --role`                    |
| Background worker | `pnpm worker` (`--once` to sweep, queue reminders, send what's due and exit)  |
| E2E tests         | `pnpm build && pnpm test:e2e`                                                 |
| Build             | `pnpm build`                                                                  |

Run lint, typecheck, tests and format check before every commit. CI (`.github/workflows/ci.yml`) runs the same checks, plus integration tests against PostgreSQL, build and e2e, on every pull request and on `main`.

## Folder structure

```text
app/                 Routes, root layout, globals.css (design tokens)
assets/photos/       AI-generated photography, imported statically by next/image
components/ui/       shadcn components, restyled to Hearthwick
components/          Shared layout pieces (SiteHeader, SiteFooter, SectionHeader)
features/<feature>/  Feature compositions, e.g. features/booking, features/manage-booking, features/order, features/home, features/account, features/crm, features/private-dining (the guest's page), features/enquiries (the staff's)
lib/                 Utilities (cn), shared types and static content, calendar files (calendar.ts)
lib/mock/            In-memory booking service for unit tests and demos without a database
lib/services.ts      The one place that picks the booking service and rate limiters (server-only)
lib/email/           Guest emails: content (booking-emails.ts, order-emails.ts, account-emails.ts, enquiry-emails.ts, render.ts) and the Mailer interface (mailer.ts)
lib/auth/            Staff auth: Better Auth factory (config.ts), data access layer (index.ts), staff accounts
lib/accounts/        Guest accounts: Better Auth factory (config.ts), data access layer (index.ts, incl. getMyBookings and getAccountOverview), rules and messages (rules.ts)
lib/host/            Host dashboard: URL helpers (day.ts), insights range (range.ts), rules and messages (rules.ts), staff-only data access (index.ts)
lib/crm/             CRM: rules, tags and messages (rules.ts), staff-only data access (index.ts: getGuestProfile, addNote, deleteNote, setTag)
lib/enquiries/       Private dining enquiries: field rules, statuses and messages (rules.ts), staff-only data access (index.ts: getEnquiries, setEnquiryStatus)
lib/db/              Drizzle schema, client, seed data, the database booking service, pickup orders (orders.ts for guests, order-list.ts for staff), host queries, manager insights (insights.ts), shared seating helpers (seating.ts), booking history (booking-events.ts), guest profiles for staff (guest-profiles.ts), their notes and tags (guest-notes.ts), the staff guest directory (guest-directory.ts), private dining enquiries (enquiries.ts), email outbox (outbox.ts), reminders (reminders.ts), the worker's sweep of old rows (sweep.ts)
drizzle/             Generated SQL migrations (never edited by hand)
scripts/             Scripts run with tsx: database (migrate, seed), staff accounts, the background worker
tests/integration/   Integration test setup; the test database must end in "_test"
e2e/                 Playwright tests
docs/                Architecture (C4) and the approved design reference
```

## Design

The approved homepage design is [docs/design-reference/homepage-design-reference.html](docs/design-reference/homepage-design-reference.html). It uses a custom templating format (`{{holes}}`, `<sc-for>`), so treat it as a visual and content spec, not code to copy. Its "Ember & Oak" wordmark is outdated: the brand is **Hearthwick**.

### Tokens (60 / 30 / 10)

| Token             | Value     | Use                                                           |
| ----------------- | --------- | ------------------------------------------------------------- |
| Biscotti Cream    | `#EAE1D3` | Page background (~60%)                                        |
| Cream light       | `#F5F0E7` | Cards, pills                                                  |
| Cream deep        | `#DCD1BF` | Image placeholders, borders                                   |
| Graphite Enamel   | `#2B2C2F` | Text, booking panel, locations band, secondary buttons (~30%) |
| Tangerine Laser   | `#FF6A14` | Primary CTAs, selected states, small highlights (~10%)        |
| Muted on cream    | `#5E5A54` | Secondary text on light surfaces                              |
| Muted on graphite | `#BDB5A8` | Secondary text on dark surfaces                               |
| Graphite border   | `#4A4B50` | Dividers on dark surfaces                                     |

- Radii: buttons and pills fully rounded, inputs 14px (`--radius`), cards 24px (`rounded-card`), hero image and banners 32px (`rounded-banner`).
- Layout: `page-container` utility (1280px max, 32px gutters, 20px on mobile).
- Type: headings in Inter Tight 700–800 (`font-heading`, `tracking-heading` -0.03em, `tracking-display` -0.04em for the H1); body in Inter 400–600.

### Rules that are easy to get wrong

- **Text on tangerine is always graphite, never white.** White on tangerine is 2.9:1; graphite is 4.9:1.
- **Focus outlines:** tangerine on cream is only 2.2:1, below the WCAG 3:1 minimum. The global `:focus-visible` outline uses `--focus-ring`: graphite on light surfaces, tangerine inside `surface-dark`. Put dark sections in `surface-dark` rather than setting `bg-secondary` by hand.
- Use tokens (`bg-primary`, `text-muted-foreground`, `bg-graphite`), never raw hex or arbitrary colour values. Brand colours are defined once in `:root` in `app/globals.css`.
- shadcn's `dark:` utilities are disabled on purpose: the site has a single light theme.

### shadcn theme mapping

| Variable                             | Colour                |
| ------------------------------------ | --------------------- |
| `background` / `foreground`          | Cream / Graphite      |
| `primary` / `primary-foreground`     | Tangerine / Graphite  |
| `secondary` / `secondary-foreground` | Graphite / Cream      |
| `card`, `popover`, `muted`           | Cream light           |
| `muted-foreground`                   | Muted on cream        |
| `accent` / `accent-foreground`       | Cream deep / Graphite |
| `border`, `input`                    | Cream deep            |
| `ring`                               | Tangerine             |

## Components

- shadcn/ui is the base. Add a component with `pnpm shadcn add <name>` (uses the locked version) only when a section needs it, then restyle it to the tokens and change its `cn` import to `@/lib/utils`.
- Button variants: `primary` (default), `secondary`, `outline`, `ghost`. Badge variants: `default`, `subtle` (inside cards), `primary`, `secondary`. Toggle-group variants: `default` (cream surfaces), `dark` (inside `surface-dark`).
- `Input` and `Textarea` are filled cream, for graphite panels and cream-light cards. Straight on the page background they'd be invisible: give them `border border-muted-foreground bg-card` there.
- Build custom only where shadcn has no fit: `GuestStepper`, `SectionHeader`, `SiteHeader`, `SiteFooter`.

## Conventions

- Server Components by default; `"use client"` only where interaction needs it, as low in the tree as possible.
- Accessibility: semantic HTML, a label on every input, visible focus, full keyboard support, WCAG AA contrast, `prefers-reduced-motion` respected.
- Responsive and mobile-first; check at 375px, 768px and 1440px.
- **Don't invent content.** Keep `[PRICE]` and `[ADDRESS]` placeholders until real content is provided. No real people's names, photos, phone numbers or addresses.
- The menu has one source, `lib/data/menu.ts`: the menu page, the homepage's featured dishes and pickup orders all read it. Its dishes are a sample menu for the concept, so they can be edited freely, but a dish's `id` is stored with orders: never rename or reuse one. Labels such as "Gluten-free" are derived (`menuItemLabels`), never typed in.
- Pickup orders: the rules (pickup times, notice, orders per time, quantities) and messages are in `lib/orders.ts`. Orders store each dish's `id` and its name as ordered, read from the menu on the server; the browser sends ids and quantities only. The basket is in `localStorage` (`features/order/use-basket.ts`) and holds dishes and a location, never who is ordering. `placeOrder` (`lib/db/orders.ts`) counts a pickup time's orders under an advisory lock, so the cap holds when guests order at once. There is no mock: `getOrderService()` always uses PostgreSQL. Staff moves go through `moveOrder` (`lib/db/order-list.ts`), forwards only (`ORDER_MOVES`), each recorded in `order_moves`. Never show or store a total while prices are `[PRICE]`.
- Simple content pages (`/gift-cards`, `/careers`, `/accessibility`) are built from `features/info/info-page.tsx`, and say plainly what doesn't exist: no gift cards on sale, no job ads. Keep the accessibility page true when something it describes changes. `MessagePage` is the layout of `app/not-found.tsx`, `app/error.tsx` and `app/global-error.tsx`.
- **Photos** are AI-generated for this concept, never taken from elsewhere. They live in `assets/photos/` (compressed JPEGs) and are wired up in `features/home/photos.ts`, not `lib/data`, which plain-Node scripts import. They show no people, text, logos or signage, and the footer says they are AI-generated. Render them with `next/image` from the static import (`fill`, `sizes`, `placeholder="blur"`); only the hero loads eagerly.
- Bookings sit behind a typed interface (`BookingService` in `lib/types.ts`): availability, holds, confirming, finding, changing and cancelling a booking, and listing the bookings made with an email (`listBookingsForEmail`, for guest accounts). On the server, `lib/services.ts` picks the PostgreSQL service (`lib/db/bookings.ts`) or the mock (`BOOKING_SERVICE=mock`). In the browser, the booking form and the manage-booking page reach it through the Server Actions in `features/booking/actions.ts` and `features/manage-booking/actions.ts`, each typed with only the part it uses (`BookingFlowService`, `ManageBookingService`; the change and cancel forms take `BookingChangeService`, so the account page reuses them), so the UI never changes when the source does. Booking rules (party size, booking window, hold length, same-day notice, per-client hold limits) live in `lib/booking.ts`. Guests don't sign in, so per-client limits key on `getClientKey()` (`lib/client-key.ts`), a keyed hash of the IP address; never store raw addresses. A booking is managed by reference plus email: every manage action re-checks both, counts towards the manage rate limit, and answers any mismatch with the same `BookingNotFoundError` message. Every booking change records a `booking_events` row with `recordBookingEvent(tx, …)` (`lib/db/booking-events.ts`) in the same transaction as the change; guests see staff only as "the restaurant".
- Server Actions take `unknown` arguments, parse them with the helpers in `lib/booking.ts`, and return expected failures as values (`ActionResult`), because production builds hide thrown error messages. In the UI, show failures with `messageForGuest(error)` (`lib/booking.ts`), which hides anything that isn't a booking error.
- State that belongs in the URL (e.g. the booking location, `?location=`, and party size, `?party=`, which "Book again" sets via `bookAgainHref`) is read with `useSearchParams` inside `<Suspense>`, so the rest of the page stays prerendered. Suspend only the part that reads it, never a stateful form or drawer: a fallback swapped for the real tree remounts it as the page hydrates and loses what the user had started (see `UrlBookingForm`).
- Tests are colocated as `*.test.ts(x)` and query by role, label or text.
- Database rules live in the schema as constraints (checks, composite foreign keys), not only in application code, and each one has an integration test. Schema changes go through `pnpm db:generate`; never edit generated files in `drizzle/`. What the schema builder can't express (e.g. the `bookings_no_overlap` exclusion constraint) goes in a migration created with `pnpm db:generate --custom --name <change>`, documented next to the table in `lib/db/schema.ts`. Prefer a new enum type over adding a value to an existing one: PostgreSQL can't use a value added by `ALTER TYPE … ADD VALUE` in the same transaction, and the migrator runs all pending migrations in one. To change an enum column's values, move the column to a new type in one migration and drop the old type in the next (`email_outbox.kind`, migrations 0016 and 0017), which also keeps `db:generate` from asking whether the type was renamed. If a check or partial index names the column's values, drop it in a migration of its own before the move, and let the move add it back (most recently 0026 to 0028): PostgreSQL can't compare the new type with the old one's values. A CHECK passes when it evaluates to NULL, so write each one so a bad row gives false (`coalesce`, or `?&` for required JSON keys) and test the missing-value case. To refuse blank text, test for a character that isn't whitespace (`~ '[^[:space:]]'`): `btrim()` strips only spaces, so newlines get past it.
- Staff pages and actions: Better Auth is a library here, not an HTTP API (no `/api/auth` route). Staff sign in at `/staff/sign-in` (`STAFF_SIGN_IN_PATH` in `lib/auth/rules.ts`), leaving `/sign-in` for guests; sign-in and sign-out are Server Actions in `features/staff/actions.ts`. Every staff page reads the session through `requireStaff()` / `getCurrentStaff()` (`lib/auth/index.ts`) inside `<Suspense>`, and every staff Server Action and staff data function (e.g. `getDaySheet`, `setArrival`, `seatWalkIn` in `lib/host`) calls `requireStaff()` itself; `proxy.ts` only redirects visitors without a session cookie and is never the only check. Accounts are created with `pnpm staff:create`; there is no public sign-up. The CRM keeps one `guest_profiles` row per booking email (lower case), created by the `bookings_guest_profile` trigger whatever writes the booking, so never insert profiles from application code; a profile finds its bookings by `lower(guest_email)` and holds no contact details of its own. Staff see who acted in a booking's history (`listStaffTimelines`); guests never do. Notes and tags (`guest_notes`, `guest_profile_tags`) are staff-only and go with their profile; notes are append-only apart from their author deleting one within `NOTE_DELETE_MINUTES`, checked inside the `DELETE` itself, and a tag is one row per profile and tag, so adding it twice is a no-op. CRM Server Actions (`features/crm/actions.ts`) call the `lib/crm` functions, which call `requireStaff()` and parse their `unknown` input; expected failures are `CrmActionError` messages. The day sheet reads each guest's tags and history in its own query (a lateral aggregate over the guest's earlier bookings, by day and time), never one query per row; badge wording and order live in `guestBadges` and `tagBadges` (`lib/crm/rules.ts`), shared with the directory. The guest directory (`/host/guests`, `searchGuests` in `lib/crm`) searches with pg_trgm (`CREATE EXTENSION` is in custom migration 0021, with the phone-digits expression index the schema builder can't express): one `UNION` branch per indexed column, so each uses its GIN index, and the word-similarity threshold is set with `set_config(…, true)` for the search's transaction only. It pages with a keyset on (last visit, id), never `OFFSET`; a booking reference goes straight to its guest.
- Private dining enquiries aren't bookings: they reserve nothing, and staff answer them by hand, so no copy promises a table, a price or a reply time. They are always stored in PostgreSQL, whatever `BOOKING_SERVICE` says. `validateEnquiry` (`lib/enquiries/rules.ts`) is the one set of field rules, run in the browser and again by `sendEnquiryAction`, which has its own per-client limit (`getEnquiryRateLimiter`). Its button waits for hydration, because Next.js 16.4 answers a form posted without JavaScript with only part of a partially prerendered page. `createEnquiry` stores the enquiry and queues its acknowledgement in one transaction. That email never repeats the guest's free text, since anyone can type someone else's address. A status change is a conditional `UPDATE` on the status the member of staff saw, with an append-only `enquiry_status_changes` row saying who made it.
- Manager-only pages and data (`/host/insights`, `getInsights` in `lib/host`) call `requireManager()` (`lib/auth/index.ts`), built on `requireStaff()`. A signed-in host gets a "Managers only" page, never a sign-in redirect, and links to manager pages are shown to managers only.
- Charts are server-rendered (`features/host/insights/column-chart.tsx`): SVG marks with HTML labels, tokens only, one series per chart, and a table of every value. No chart library.
- Guest accounts mirror staff auth with a second Better Auth instance (`createGuestAuth` in `lib/accounts/config.ts`) on its own tables (`guests`, `guest_sessions`, `guest_accounts`, `guest_verifications`) and cookie prefix (`hw-guest`), so neither kind of session opens the other's pages. Sign-up, sign-in, confirming an email, asking for a new link and sign-out are Server Actions in `features/account/actions.ts`; forgotten passwords in `password-actions.ts`; the settings (details, preferences, password, sign out everywhere, delete) in `settings-actions.ts`. Guest pages read the session through `requireGuest()` / `getCurrentGuest()` (`lib/accounts/index.ts`) inside `<Suspense>`, and every guest Server Action that needs a guest calls `requireGuest()` itself; `proxy.ts` sends `/account` visitors without an `hw-guest` cookie to `/sign-in`, as a shortcut only. Never reveal whether an email has an account: sign-up always answers "check your inbox" (an existing account gets an `account_exists` email instead), and sign-in gives one message for an unknown email or a wrong password. Verification links go to `/verify-email`, which confirms on a button press (a Server Action), never on opening the link. Sign-up and new-link requests share one per-client limit (`getAccountEmailRateLimiter`), and guest sign-in has its own (`getGuestSignInRateLimiter`), which every password check (changing it, deleting the account) also counts towards; reset requests have theirs (`getPasswordResetRateLimiter`). Reset links go to `/reset-password`, set the password with a form, end every session and sign the guest in; settings actions only ever act on `requireGuest()`'s guest, never an id from the browser, and deleting an account needs the password (Better Auth would otherwise accept a recent session alone). `/account` lists a guest's bookings by their session's verified email (`getMyBookings()`), never an email from the browser: the account's change and cancel actions take only a reference, look the booking up with `{ reference, email: guest.email }` through the manage methods, and count towards the manage rate limit. The header's account link (`components/account-nav.tsx`) reads the session inside `<Suspense>` with a static "Sign in" fallback, so every page is partially prerendered; if the session can't be read it falls back to "Sign in", so a database outage never takes down a page that doesn't need it.
- Guest emails go through the outbox (`lib/db/outbox.ts`), never by calling a mailer from a request: queue a booking email with `enqueueBookingEmail(tx, …)` inside the same transaction as the booking change it reports, a pickup order's email with `enqueueOrderEmail(tx, …)` the same way, and an account email (verification, account exists, password reset) with `enqueueAccountEmail(db, …)`. Checks tie `booking_id` and `order_id` to the kind: booking emails have the first, order emails the second, account emails neither. The worker (`scripts/worker.mts`) sends them at least once, with the outbox row's id as the idempotency key, and removes an account email's link (it holds a token) in the same update that marks it sent or failed. Reminders are the one email no request queues: the worker's `queueDueReminders` (`lib/db/reminders.ts`) queues one per booking time (a partial unique index and `ON CONFLICT DO NOTHING`, so running workers at once is safe and a moved booking is reminded again) for confirmed, unmarked bookings starting within 24 hours that were made at least 6 hours before, unless the guest's confirmed account turned reminders off. Email content is plain text from `lib/email/` (`renderEmail` picks the template by kind), and the same no-invented-content rule applies. Links come from `SITE_URL`. `MAILER` picks the mailer (`getMailer`): `log` prints emails, `resend` sends them (`lib/email/resend.ts`). A mailer's errors are kept in the outbox (`last_error`), so they never include the recipient or the API key.
- Calendar files are built in the browser from data the page already has (`AddToCalendar`, `lib/calendar.ts`), so no endpoint serves bookings: bookings carry their `seating` (end time and the location's IANA timezone) for this, and times are written in UTC. A signed-in guest's details reach the booking form through `getSavedGuestDetailsAction`, which takes no arguments and only fills empty fields; their preferences reach it through `getBookingDefaultsAction`, which apply only where the URL and the guest haven't chosen.
- Data kept only while it's needed is deleted by the worker's sweep (`lib/db/sweep.ts`), with its retention as named constants there. A new table of short-lived rows (tokens, counters, expired state) gets a rule in `sweep` and an integration test, and the sweep never touches what requests still rely on.
- SEO: every route exports `metadata` (title, description, canonical); add new public routes to `app/sitemap.ts` (staff and guest account pages, such as `/sign-in`, `/sign-up`, `/verify-email` and `/account`, are `noindex` and left out). Absolute URLs come from `SITE_URL` via `lib/seo.ts`. Structured data never contains placeholder content such as `[ADDRESS]`: omit the field until real data exists.
