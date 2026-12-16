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
pnpm db:start     # local Postgres with the migrations applied
pnpm db:test      # RLS and guard tests
pnpm dev          # web on :3000, API on :3001 (GET /health)
```

## Contributing

Work in your fork on a `feat/…`, `fix/…` or `chore/…` branch and open a pull request into `main`. CI must pass.
