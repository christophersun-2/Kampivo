# Kampivo

Campus marketplace for Nigerian students. Next.js 15, Postgres, Drizzle.

Students buy and sell on campus. A seller verifies a Student ID before their
listings go live. Admins review the IDs, the listings, the users and the reports.

## Features

- Sign up, sign in, session cookies, rate limits, leaked-password check.
- Listings with photos, category, campus and price. Search, filters, paging.
- Student ID verification with an admin review step.
- Messages, notifications, saved items and seller shops.
- Admin panel: IDs, listings, users, reports, shops, categories, campuses,
  announcements, settings, admins, audit log, security.
- Admin two-step sign-in (TOTP). Virus scan on every upload.
- Daily cleanup of expired listings, old rows and old sessions.

Orders, escrow, reviews and payouts are not live. They need a payment provider.

## Run it locally

You need Node.js 20 or newer and Docker.

```
cp .env.example .env
docker compose up -d db
npm install
npm run db:push
npm run db:seed
npm run dev
```

The app opens at http://127.0.0.1:3100. The first admin comes from
`BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` in `.env`. Change that
password after the first sign-in.

## Environment variables

| Name | What it does |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `DATABASE_POOL_MAX`, `DATABASE_STATEMENT_TIMEOUT_MS` | Connection pool size and query time limit |
| `AUTH_SECRET` | Signs session cookies. Use a long random string |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | First super admin, made by `npm run db:seed` |
| `APP_URL` | Public base URL used in links |
| `STORAGE_DRIVER`, `STORAGE_DIR` | Where uploads are saved. `local` writes to a folder |
| `CLAMAV_HOST`, `CLAMAV_PORT` | Virus scanner for uploads. An empty host skips the scan |
| `PAYSTACK_SECRET_KEY`, `FLUTTERWAVE_SECRET_KEY` | Payment keys, not used yet |

An empty `CLAMAV_HOST` skips the scan and logs one warning. A scanner that is set
but not reachable refuses the upload.

## Folders

| Path | What it holds |
| --- | --- |
| `app/` | Pages and API routes |
| `app/actions/` | Server actions |
| `components/` | UI components |
| `src/lib/` | Auth, database, storage, virus scan, two-step sign-in, rate limit |
| `src/db/` | Schema and seed |
| `drizzle/` | SQL migrations |
| `scripts/` | Cleanup job and database backup |

## Commands

```
npm run dev        # dev server on port 3100
npm run build      # production build
npm run db:push    # apply the schema
npm run db:seed    # seed campuses, categories, first admin
npm run cleanup    # expire old rows now
npm run typecheck  # type check
```

## Deploy with Docker

Set `AUTH_SECRET`, `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` in
`.env`, then:

```
docker compose up -d --build
```

`scripts/backup.sh` dumps the database and keeps 14 days of backups. Call it from
cron on the server.

## Notes

- The local driver saves uploads to `.storage/`. Back this folder up with the database.
- `.env` holds secrets and is not in the repository.
- Every role check runs on the server.
- `GET /api/health` reports the database, the file folder and the virus scanner. Use it for an uptime check.
