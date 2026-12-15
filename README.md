# Hearthwick

[![CI](https://github.com/Mattshj/nextjs-restaurant-template/actions/workflows/ci.yml/badge.svg)](https://github.com/Mattshj/nextjs-restaurant-template/actions/workflows/ci.yml)

Website and booking platform for Hearthwick, a fictional multi-location restaurant group: a concept project by MapleCatch Solutions.

The goal is to show real engineering depth behind a polished restaurant site: a booking engine that handles many users at once, a host dashboard, CRM and analytics. The current stage is the foundation, the homepage and online booking from PostgreSQL: live availability, race-safe table holds with per-guest limits, confirmed bookings with a reference, and a page where guests change or cancel a booking with that reference and their email. Guests can also create an optional account, which lists every booking made with their email and lets them change or cancel upcoming ones. The full menu is at `/menu`, where guests filter by diet and leave out allergens. At `/order` they order from it for pickup, and pay when they collect. Groups enquire about private events at `/private-dining`.

> **Status:** in early development. Features are added through small, reviewed pull requests; see the commit history and closed PRs for progress.

## Tech stack

| Area      | Choice                                                                                |
| --------- | ------------------------------------------------------------------------------------- |
| Framework | [Next.js 16](https://nextjs.org) (App Router, Cache Components, Partial Prefetching)  |
| UI        | [React 19](https://react.dev)                                                         |
| Language  | [TypeScript](https://www.typescriptlang.org) in strict mode                           |
| Styling   | [Tailwind CSS v4](https://tailwindcss.com) with CSS-first design tokens               |
| UI kit    | [shadcn/ui](https://ui.shadcn.com) (Radix), restyled to the Hearthwick theme          |
| Testing   | [Vitest](https://vitest.dev) and [React Testing Library](https://testing-library.com) |
| Linting   | [ESLint](https://eslint.org) with the Next.js Core Web Vitals and TypeScript configs  |

## Getting started

### Prerequisites

- Node.js 24 LTS (pinned in `.nvmrc`; run `nvm use`)
- pnpm 12, enabled through Corepack (`corepack enable`); the exact version is pinned in `package.json`

### Install and run

```bash
git clone <repository-url>
cd restaurant-template
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) to see the site.

### Environment

Copy `.env.example` to `.env.local` for local overrides. In every deployed environment, set:

| Variable             | Purpose                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `SITE_URL`           | Public base URL, used for canonical links, Open Graph URLs, the sitemap and structured data. Defaults to `http://localhost:3000`.         |
| `DATABASE_URL`       | PostgreSQL connection string for the app and the `db:*` scripts.                                                                          |
| `TEST_DATABASE_URL`  | Separate PostgreSQL database for integration tests. Its name must end in `_test`, because the test setup rebuilds its schema.             |
| `BOOKING_SERVICE`    | `database` (default) or `mock`. `mock` serves availability and bookings from memory, for demos without a database; the e2e tests use it.  |
| `CLIENT_KEY_SECRET`  | Secret for hashing client IP addresses into the keys used by per-client hold limits. Without it, limits reset when the server restarts.   |
| `BETTER_AUTH_SECRET` | Signs staff and guest session cookies and email verification links. Required in production.                                               |
| `MAILER`             | How the worker sends email: `log` (default) prints each email instead of sending it; `resend` sends it with [Resend](https://resend.com). |
| `RESEND_API_KEY`     | Resend API key. Required with `MAILER=resend`.                                                                                            |
| `EMAIL_FROM`         | Sender, e.g. `Hearthwick <bookings@example.com>`, at a domain verified with Resend. Required with `MAILER=resend`.                        |
| `BETTER_AUTH_URL`    | Origin staff and guests sign in from. Defaults to `SITE_URL`.                                                                             |

### Database

The booking engine uses PostgreSQL 16 with [Drizzle ORM](https://orm.drizzle.team). Without a database the pages load, but finding a table, ordering for pickup and signing in fail (`BOOKING_SERVICE=mock` covers bookings only). There's no need to install one:

```bash
pnpm db:local   # leave it running beside `pnpm dev`
```

It runs PostgreSQL from `node_modules` on port 5433, keeps its data in `.local-db/` (git-ignored; delete the folder to start again), creates the app and test databases, applies migrations, loads the seed data, and writes `.env.local` with fresh secrets if there isn't one. To confirm a guest account locally, run `pnpm worker` and open the link it prints.

To use your own PostgreSQL instead, run this once as a superuser (replace the password):

```sql
CREATE ROLE hearthwick LOGIN PASSWORD 'change-me';
CREATE DATABASE hearthwick OWNER hearthwick;
CREATE DATABASE hearthwick_test OWNER hearthwick;
```

Put both connection strings in `.env.local`, then:

```bash
pnpm db:migrate         # apply migrations to DATABASE_URL
pnpm db:seed            # load locations, tables and service times
pnpm test:integration   # rebuilds the test database and runs integration tests
```

Guests don't need an account to book, but can create one at `/sign-up`: they confirm their email with the link the worker sends, then sign in at `/sign-in` to `/account`. It opens on their next booking (how soon it is, with change, cancel and add to calendar) and a few numbers: upcoming bookings, visits, a favourite location once there is one, and when they joined. Below, under Upcoming, Past and Cancelled tabs (kept in `?tab=`), it lists every booking made with their confirmed email, including those from before the account existed; upcoming ones can be changed or cancelled there, or added to a calendar (an `.ics` file, also offered after booking and on `/manage-booking`), and past ones booked again with the same place and party. Each has a history: when it was booked, moved or cancelled, and when the restaurant seated the guest. A signed-in guest's name, email and phone are filled in when they book. Once signed in, the header's "Sign in" link becomes "Your account". At `/account/settings` guests edit their name and phone, choose their preferences (a reminder email the day before each booking, on unless turned off, and a usual party size and favourite location for the booking form to start with), change their password (which signs them out everywhere else), sign out everywhere, or delete the account; their bookings stay, and can still be managed with the reference and email. A forgotten password is reset from `/forgot-password` with a link that works once for 30 minutes. Guest and staff accounts are separate.

Staff sign in at `/staff/sign-in` (linked from the footer) to reach the host dashboard at `/host`, which lists each location's bookings by day. Badges beside each guest show their tags (allergies and "do not book" first), which visit this is and any past no-shows. On today's sheet, hosts mark guests seated or no-shows (a no-show frees the table) and seat walk-ins at the smallest free table. A guest's name opens their profile: contact details, visits, no-shows, cancellations, their usual party and favourite location, and their bookings, each with a history naming the staff member who acted. Staff tag guests (VIP, regular, allergy, accessibility needs, do not book) and leave notes for each other; guests never see either. Every guest is listed at `/host/guests`, most recently seated first, with their visits, no-shows, last visit, next booking and tags; staff search it by part of a name or email (typos included), a phone number's digits, or a booking reference, which opens that guest's profile. Private dining enquiries are at `/host/enquiries`, new ones first, where staff filter them by status and mark each one contacted, confirmed or closed, with who did it and when. Managers also get insights at `/host/insights`: a location's covers per day, bookings and walk-ins, no-show and cancellation rates, the median time between booking and sitting down, and the busiest days and hours, for the last 28 days or a chosen range of up to 366. Hosts are shown "Managers only" there. Every location's pickup orders for a day are at `/host/orders`, by pickup time, where staff mark each one ready, then collected, or cancel it, which emails the guest. There is no public sign-up; create an account with:

```bash
STAFF_PASSWORD='at least 12 characters' pnpm staff:create --name "Sam Host" --email sam@example.com --role host
```

At `/order`, guests choose a location, fill a basket (kept in their browser, so it survives a reload), pick a day and time up to a week ahead, and get a reference. Pickup times are every 15 minutes while the location is open, need 45 minutes' notice, and take six orders each; these rules are constants in `lib/orders.ts`. No prices are shown or stored yet, and nothing is paid online. At `/manage-order`, with the reference and their email, guests see where an order is and cancel it, until 45 minutes before pickup or once staff have marked it ready. To change an order, they contact the restaurant.

Guests are emailed when a booking is confirmed, changed or cancelled, when a pickup order is placed or cancelled, and when a private dining enquiry arrives. The email is queued in the database with the change it reports, and the background worker sends it. The worker also queues a reminder for each booking starting within the next 24 hours (once per booking time, and not for bookings made in the last 6 hours). The worker also sweeps old rows: expired holds, stale rate-limit windows, emails sent over 30 days ago and expired sessions. Run it alongside the app:

```bash
pnpm worker   # prints emails to the console unless MAILER=resend
```

After changing `lib/db/schema.ts`, run `pnpm db:generate --name <change>` and commit the new SQL file in `drizzle/`.

## Scripts

| Command                 | What it does                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`              | Start the development server                                                                                                        |
| `pnpm build`            | Create an optimised production build                                                                                                |
| `pnpm start`            | Serve the production build                                                                                                          |
| `pnpm lint`             | Lint the project with ESLint                                                                                                        |
| `pnpm typecheck`        | Generate Next.js route types, then typecheck with TypeScript                                                                        |
| `pnpm format`           | Format all files with Prettier                                                                                                      |
| `pnpm format:check`     | Check formatting without writing                                                                                                    |
| `pnpm test`             | Run the unit tests once with Vitest                                                                                                 |
| `pnpm test:watch`       | Run the unit tests in watch mode                                                                                                    |
| `pnpm test:integration` | Run integration tests against `TEST_DATABASE_URL`                                                                                   |
| `pnpm db:generate`      | Generate a SQL migration from `lib/db/schema.ts`                                                                                    |
| `pnpm db:local`         | Run PostgreSQL for local development, migrated and seeded                                                                           |
| `pnpm db:migrate`       | Apply migrations (`--test` for the test database)                                                                                   |
| `pnpm db:seed`          | Load development data                                                                                                               |
| `pnpm staff:create`     | Create a staff account (`--name`, `--email`, `--role` `host` or `manager`; password from `STAFF_PASSWORD`)                          |
| `pnpm worker`           | Run the background worker that queues reminders, sends guest emails and sweeps old rows (`--once` to do each once and exit)         |
| `pnpm test:e2e`         | Run Playwright smoke tests against a production build (run `pnpm build` first; first time: `pnpm exec playwright install chromium`) |

## Photography

The food and room photos in `assets/photos/` were generated with AI (Figma's image generator) for this concept project, so no one else's photography is used. They show no people, text, logos or signage, and the site footer says they are AI-generated. Replace them with real photography when it exists.

## Project structure

```text
app/              Routes, root layout and design tokens (globals.css)
components/ui/    shadcn/ui components, restyled to Hearthwick
components/       Shared layout pieces (header, footer, section header)
features/         Feature code: home sections, booking panel, manage booking, pickup orders, private dining, staff sign-in, guest accounts
lib/              Types, content, booking rules and utilities
lib/auth/         Staff authentication (Better Auth) and the staff data access layer
lib/accounts/     Guest accounts (a separate Better Auth instance) and the guest data access layer
lib/email/        Guest emails (bookings, pickup orders, enquiries and accounts): their content and the mailer that sends them
lib/host/         Host dashboard data (staff only)
lib/enquiries/    Private dining enquiries: rules, and staff-only data
lib/mock/         In-memory booking service, for unit tests and demos
lib/db/           Database schema, client, seed data, booking and order services and email outbox
drizzle/          Generated SQL migrations
scripts/          Database scripts (migrate, seed, staff accounts) and the background worker
tests/integration/ Integration test setup (test database)
e2e/              Playwright smoke tests
docs/             Architecture (C4 diagrams) and the approved design reference
assets/photos/    AI-generated photography (see below)
```

## Development workflow

- `main` is always deployable. All work happens on short-lived branches named `<type>/<issue>-<short-name>`, for example `feat/12-menu-section`.
- Each change starts from a GitHub issue and lands through a pull request that links it.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
- Lint, typecheck, tests and build must pass before a change is merged. [GitHub Actions](.github/workflows/ci.yml) runs all of them on every pull request and on `main`, including the integration tests against a PostgreSQL 16 service container.
- Project conventions and design tokens are documented in [CLAUDE.md](CLAUDE.md).
