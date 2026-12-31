# Database login role for the API

The migrations create the NOLOGIN roles `app`, `app_worker`, `app_platform` and `app_hr` (bible §26.3). Services log in with their own roles, which are members of these. Run this once per Supabase project, in the SQL editor, with a generated password:

```sql
CREATE ROLE gallery_api LOGIN NOBYPASSRLS PASSWORD '<generated>';
GRANT app TO gallery_api;
-- For the /admin screens only: the API switches to it inside one transaction and never holds it otherwise.
GRANT app_platform TO gallery_api WITH INHERIT FALSE, SET TRUE;

CREATE ROLE gallery_worker LOGIN NOBYPASSRLS PASSWORD '<generated>';
GRANT app_worker TO gallery_worker;
```

The API's `DATABASE_URL` uses the transaction pooler (port 6543) with user `gallery_api.<project-ref>`. Keep passwords only in Railway variables.

## The first platform admin

`/admin` is open only to people in `platform_staff` (roles PSA, VER, TNS, SUP, PCUR, PFIN; bible §6.3). Sign in once with the person's own email so their user exists, then run:

```sql
INSERT INTO platform_staff (user_id, role) SELECT id, 'PSA' FROM users WHERE lower(email) = lower('<email>');
```

The first admin adds and ends everybody else at `/admin/system/staff`. Add a second admin soon: changes to reference data need two. If the only admin is gone, use the statement above again, and to end their access: `UPDATE platform_staff SET revoked_at = now() WHERE user_id = '<id>';`

Also in the Supabase dashboard:

- Data API: turn it off, or remove `public` from its exposed schemas (ADR 0002).
- Auth: keep **Confirm email** and **Secure email change** on. With either off, somebody with an open session can move the account to their own address.
- Auth: keep anonymous sign-ins off. `public.users` needs an email or a phone.
