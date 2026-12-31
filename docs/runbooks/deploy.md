# Deploying

Every merge to `main` deploys to **staging** from GitHub Actions (`.github/workflows/ci.yml`), once the
tests pass, in this order:

1. `migrate`: `supabase db push` applies new migrations to the staging database.
2. `api`: `railway up` builds `apps/api/Dockerfile` and deploys it to Railway (Singapore).
3. `web`: Vercel builds `apps/web` and deploys it (functions in `bom1`, Mumbai).

The database goes first, so new code never runs against an old schema. Migrations must still be safe for the
version of the code already running (bible §36: expand, then contract). Production comes later, from a tagged
release, when the first pilot gallery is ready.

Deploys run from Actions, not from the platforms' own GitHub apps, so the order above holds and the platforms
need no access to the repository.

## One-time setup for an environment

### Supabase (Mumbai)

1. Create the project in region `ap-south-1`, for example `galleryos-staging`.
2. In the SQL editor, create the API's login role (`docs/runbooks/database-roles.md`).
3. Settings, Data API: turn it off, or remove `public` from the exposed schemas (ADR 0002).
4. Authentication, Sign In / Providers: **Confirm email** and **Secure email change** on (why:
   `docs/runbooks/database-roles.md`), anonymous sign-ins off, email codes of 6 digits. URL configuration: set the
   site URL to the web app's address.
   - Multi-Factor: authenticator apps (TOTP) on. Owners, directors, finance, accountants and HR cannot work without it.
   - Emails: paste the subjects from `supabase/config.jsonc` and the templates from `supabase/templates/`:
     `sign-in-code.html` for "Confirm sign up" and "Magic link", `change-email.html` for "Change email address".
     Without them people get a link where the app asks for a code.
   - SMTP settings: a real mail provider. Supabase's own sends only a few emails an hour.
5. Check that `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` lists a key. The API only accepts
   tokens it can check against this list. If it is empty, switch the project to asymmetric JWT signing keys
   (Settings, JWT Keys).

### Railway (Singapore)

Project `galleryos`, environment `staging`, an empty service `api`, with these settings:

| Setting | Value |
|---|---|
| Region | `asia-southeast1-eqsg3a`, 1 replica |
| Dockerfile path | `apps/api/Dockerfile` |
| Healthcheck path | `/health` |
| Public domain | generate one |

Variables on `api`:

| Variable | Value |
|---|---|
| `DATABASE_URL` | transaction pooler, port 6543, user `gallery_api.<ref>` |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `PUBLIC_WEB_URL` | the web app's address |
| `NFC_MASTER_KEY` | 64 hex characters, made for this environment only |
| `FIELD_ENCRYPTION_KEY` | 64 other hex characters, also only for this environment |
| `SMTP_URL`, `EMAIL_FROM` | the mail provider and the sender; without them emails wait in the outbox |
| `CLOUDINARY_URL` | without it picture uploads are refused |
| `CLAMAV_ADDRESS` | `host:3310` of a ClamAV service; without it messages carry no files |

The API does not start without the first five. Keep a copy of both keys outside Railway
(`docs/runbooks/backup-and-restore.md`). Railway sets `PORT`; the API listens on it.

For `CLAMAV_ADDRESS`, add a second service from the image `clamav/clamav` to the same project, without a public
domain, and use its private address. Allow 4 GB of memory for it.

### Vercel

Project with root directory `apps/web`. Variables for the Production target (which is staging until production
exists):

| Variable | Value |
|---|---|
| `API_URL` | the Railway domain of `api`, with `https://` |
| `SITE_URL` | the web app's own address; tags are written with it |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase, Settings, API Keys |
| `NOINDEX` | `1` on staging, so test galleries stay out of search engines; not in production |
| `GRIEVANCE_OFFICER` | `Name\|email\|postal address`; must be set before launch |
| `NEXT_PUBLIC_MAP_TILES`, `NEXT_PUBLIC_MAP_CREDIT` | from a map provider with a contract; without them there is no map |

### GitHub

In repository settings, Environments, create `staging` with:

| Kind | Name | Value |
|---|---|---|
| secret | `SUPABASE_DB_URL` | session pooler URL, port 5432, user `postgres.<ref>`, for migrations |
| secret | `RAILWAY_TOKEN` | a Railway project token for `staging` |
| secret | `VERCEL_TOKEN` | a Vercel access token |
| variable | `VERCEL_ORG_ID` | from `.vercel/project.json` after `vercel link` |
| variable | `VERCEL_PROJECT_ID` | the same file |

## Checking a deploy

- `https://<api domain>/health` answers `{"status":"ok"}`.
- `https://<web domain>/s/ZZZZ9999` shows the not-found page, which means the web app reached the API.
- The Actions run for the merge shows `migrate`, `api` and `web` green.
- After the first deploy: sign in with a new address (the email must hold a 6-digit code), set up an authenticator,
  create a gallery, and add the first platform admin (`docs/runbooks/database-roles.md`).
- With Cloudinary set: upload a phone photo that holds a position, download it from the public page, and check that
  the position is gone.

## Rolling back

- Web: Vercel, Deployments, promote the previous deployment.
- API: Railway, Deployments, redeploy the previous one.
- Database: migrations are not rolled back. Write a new migration that undoes the change. To restore data, use
  point-in-time recovery (`docs/runbooks/backup-and-restore.md`).
