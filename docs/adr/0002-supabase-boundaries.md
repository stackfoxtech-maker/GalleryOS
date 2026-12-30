# ADR 0002: How Gallery OS uses Supabase, Cloudinary and search

- Status: accepted
- Date: 2026-12-16
- Bible: §25.2, §25.4, §26, §28, §13

## Decision

1. **Supabase is Postgres and Auth only.** The web server signs people in with Supabase Auth (a one-time code by email) and keeps the session in httpOnly cookies, so the browser never holds a token; it sends the access token to the API on the user's behalf. Browsers never read or write tables through the Data API: the migrations revoke every table grant from `anon` and `authenticated`, and a test checks that.
2. **The API connects as a login role that is a member of `app`** (NOBYPASSRLS), through the Supabase pooler in transaction mode, and sets `app.tenant_id` and `app.user_id` with `SET LOCAL` in each transaction, as §25.4 requires. The `service_role` key is never given to the API. Setup: [docs/runbooks/database-roles.md](../runbooks/database-roles.md).
3. **`public.users.id` is the Supabase Auth user id.** A trigger on `auth.users` creates the `public.users` row at sign-up.
4. **Images:** artwork images go from the browser straight to Cloudinary as private (`authenticated`) assets, under `{tenant}/{artwork}/{id}`. Nobody can fetch an original: pages get only resized copies through URLs the API signs, and Cloudinary drops EXIF and GPS data from those copies. The public page shows them only for published works. Private documents (invoices, IDs, agreements) go to private Supabase Storage buckets with a key prefix per tenant. *Amended 2026-12-30:* originals were to live in Supabase Storage with Cloudinary holding only published copies; that needed a second store and a copy job, and Vercel caps request bodies at 4.5 MB, so uploads must go direct to the store anyway.
5. **Search in R1** uses Postgres full-text search and `pg_trgm` instead of OpenSearch. Revisit when facet or geo queries get slow.

## Consequences

- Row-level security stays the main tenant wall, as in the bible.
- Supabase project setting: turn the Data API off, or remove `public` from its exposed schemas, as a second layer.
- Keys are UUID v7 made by the application (§26). Fixed catalogue rows seeded in SQL use `gen_random_uuid()` and are looked up by code.
