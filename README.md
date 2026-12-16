# GalleryOS

Gallery OS, built from the Gallery OS Developer Bible v2.

| Path | What | Deploys to |
|---|---|---|
| `apps/web` | Next.js public site (console and admin follow) | Vercel |
| `apps/api` | NestJS modular monolith | Railway |
| `supabase/migrations` | Database schema, RLS and grants | Supabase |
| `supabase/tests` | pgTAP tests for tenant isolation and database guards | CI |
| `docs/adr` | Decisions that depart from the bible | |
| `docs/runbooks` | One-time and operational steps | |

## Run locally

Needs Node 24, pnpm 11 and Docker.

```sh
pnpm install
pnpm exec supabase start   # local Postgres and Auth, migrations and seed applied
pnpm db:test               # database tests: RLS, guards, short links, NFC taps
pnpm test                  # API unit tests
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm dev                   # web on :3000, API on :3001 (GET /health)
```

## Contributing

Work in your fork on a `feat/…`, `fix/…` or `chore/…` branch and open a pull request into `main`. CI must pass.
