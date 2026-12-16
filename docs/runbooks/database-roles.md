# Database login role for the API

The migrations create the NOLOGIN roles `app`, `app_worker`, `app_platform` and `app_hr` (bible §26.3). Services log in with their own roles, which are members of these. Run this once per Supabase project, in the SQL editor, with a generated password:

```sql
CREATE ROLE gallery_api LOGIN NOBYPASSRLS PASSWORD '<generated>';
GRANT app TO gallery_api;

CREATE ROLE gallery_worker LOGIN NOBYPASSRLS PASSWORD '<generated>';
GRANT app_worker TO gallery_worker;
```

The API's `DATABASE_URL` uses the transaction pooler (port 6543) with user `gallery_api.<project-ref>`. Keep passwords only in Railway variables.

Also in the Supabase dashboard:

- Data API: turn it off, or remove `public` from its exposed schemas (ADR 0002).
- Auth: keep anonymous sign-ins off. `public.users` needs an email or a phone.
