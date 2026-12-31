# GalleryOS

Gallery OS, built from the Gallery OS Developer Bible v2.

| Path | What | Deploys to |
|---|---|---|
| `apps/web` | Next.js public site and gallery console (`/app`); admin follows | Vercel |
| `apps/api` | NestJS modular monolith | Railway |
| `supabase/migrations` | Database schema, RLS and grants | Supabase |
| `supabase/tests` | pgTAP tests for tenant isolation and database guards | CI |
| `docs/adr` | Decisions that depart from the bible | |
| `docs/runbooks` | One-time and operational steps: setup, backups, incidents | |

## Run locally

Needs Node 24, pnpm 11 and Docker.

```sh
pnpm install
pnpm exec supabase start   # local Postgres and Auth, migrations and seed applied
pnpm db:test               # database tests: RLS, guards, short links, NFC taps
pnpm test                  # API unit tests
cp apps/api/.env.example apps/api/.env   # then fill NFC_MASTER_KEY and FIELD_ENCRYPTION_KEY as it says
cp apps/web/.env.example apps/web/.env.local
pnpm dev                   # web on :3000, API on :3001 (GET /health)
```

Sign in at http://localhost:3000/auth with any email. Supabase does not send mail locally: the code is in
Mailpit at http://127.0.0.1:54324. A new account is asked to create its gallery, then opens the console.
To try staff access, invite a second email under Users and access, then sign in with it in a private window
and accept. The invitation email, with its link, is in Mailpit too.
Image uploads need `CLOUDINARY_URL` in `apps/api/.env` (a free Cloudinary account works); without it the rest of
inventory works and uploads say they are not set up.
To try an enquiry, publish a work, open its public page in a private window and ask about it: the code goes
to Mailpit, and the enquiry appears on the dashboard, under Inbox and as an email to the gallery's staff.
To try an invoice, add a legal name, an address and a GSTIN under Settings and a rate under Tax and invoicing;
the draft lists whatever is still missing.
Emails need `SMTP_URL` and `EMAIL_FROM` in `apps/api/.env`; the values in `.env.example` send to Mailpit.

## Deploy

Merges to `main` deploy to staging from CI: migrations, then the API, then the web app. Setup and rollback are
in [docs/runbooks/deploy.md](docs/runbooks/deploy.md).

## Contributing

Work in your fork on a `feat/…`, `fix/…` or `chore/…` branch and open a pull request into `main`. CI must pass.
