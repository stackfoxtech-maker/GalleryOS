# Backups and restoring the database

Everything Gallery OS knows is in one Supabase database: records, money, files (encrypted) and sign-ins. Pictures,
videos and voice notes are in Cloudinary; the database holds only their names.

## What must be on before the first real gallery

| What | Where | Why |
|---|---|---|
| Pro plan or higher, with point-in-time recovery at **28 days** | Supabase, Add-ons | The free plan has no backups. Supabase loses at most about 2 minutes (the bible's target is 5). |
| Backup of originals | Cloudinary, the product environment's backup setting | A database restore does not bring back a deleted picture. |
| A weekly copy kept outside Supabase (below) | A private, encrypted bucket in Hyderabad (`ap-south-2`) | Deleting the project also deletes its backups, and Supabase does not say it copies them to a second region. |
| `FIELD_ENCRYPTION_KEY` and `NFC_MASTER_KEY` written down | Where the owner keeps production secrets, never beside a backup | Without the first, every restored PAN, bank account, file and Razorpay secret stays unreadable. |

**Differs from the bible (§24.12):** it asks for 35 days of point-in-time recovery; Supabase offers 28 at most. The
weekly copies cover the rest if they are kept for at least 5 weeks. The owner should accept this or choose another host.

## Which way back

| What happened | Do |
|---|---|
| Somebody deleted or changed a few records | Restore to a **new** project, copy those records back by hand, delete the new project. Everyone keeps working. |
| A bad release or script damaged a lot | Restore **in place** to just before it. |
| The project or the region is gone | Load the weekly copy into a new project. Everything since that copy is lost: plan for hours. |

Try the first way whenever it is enough: an in-place restore takes everybody offline and loses all work since the chosen moment.

## Restore in place

Two people, one doing and one reading along. Write down the time of each step.

1. **Stop the API**: Railway, the `api` service, remove the active deployment. Nothing may write or send while you work.
2. **Save the damaged database first**: make a copy (as in "The weekly copy"). It holds the work that the restore will lose.
3. Save the document numbers, because invoices sent since then are with buyers and their numbers may not be used again:
   ```sh
   psql "$DB" -c "\copy (SELECT * FROM invoice_series) TO 'series.csv' CSV"
   ```
4. Supabase, Database, Backups, Point in time: choose the moment, just before the damage. Times are shown in your own zone.
5. When the project is back, set the password of the API's login again; backups do not hold it:
   `ALTER ROLE gallery_api PASSWORD '<the one in DATABASE_URL>';`
6. Check it: `psql "$DB" -At -v ON_ERROR_STOP=1 -f scripts/restore-check.sql`. "newest audit" must be just before the
   moment you chose, and `gallery_api` must say `bypasses rls: f, member of: app app_platform`.
7. If the release being undone had a migration, deploy the API version that fits `migration …` in that list.
8. Put the document numbers forward:
   ```sh
   psql "$DB" -v ON_ERROR_STOP=1 <<'SQL'
   BEGIN;
   CREATE TEMP TABLE before_restore (LIKE invoice_series) ON COMMIT DROP;
   \copy before_restore FROM 'series.csv' CSV
   INSERT INTO invoice_series SELECT * FROM before_restore
     ON CONFLICT (tenant_id, gstin, fy, kind) DO UPDATE SET next_no = greatest(invoice_series.next_no, excluded.next_no);
   COMMIT;
   SQL
   ```
   The gap in the numbers is right: those invoices exist outside the database. Tell each gallery which ones to enter again,
   from the copy of step 2, and their accountant.
9. Start the API. It sends the emails that were waiting at that moment, so a few people get one twice.

### Then put right what the restore undid

Compare with the copy of step 2, table by table (`restore-check.sql` on both shows where the counts differ).

- **Money.** In each gallery with Razorpay, Settings, Integrations, **Check now**: links that the database knows are brought up to date. Payments on links made after the restored moment are not found this way; take them from the copy.
- **Deleted people.** Requests made before that moment run again by themselves within the hour. Requests made after it are
  forgotten: find them in the copy (`account_deletions`, and `contacts` with `erasure_requested_at`) and make them again. The law requires it.
- **Permissions taken away.** Members removed, sessions ended, consents withdrawn and pages taken down after that moment
  are back. Do these first, from `audit_log` in the copy.
- **Tags.** The tap counter goes back, so a copied tap from the lost hours would pass once.

## The weekly copy

Needs this repository, Docker and the direct (or session pooler, port 5432) connection string of the project.

```sh
pnpm exec supabase db dump --remote="$DB" --data-only --use-copy -s auth,public -f data.sql
psql "$DB" -At -v ON_ERROR_STOP=1 -f scripts/restore-check.sql > source.txt
git rev-parse HEAD > version.txt
```

Encrypt the three files together before they leave the machine, then delete the originals. They hold every collector's
details: only the people who may open the production database may open them. Delete copies after 5 weeks, so that erased people do not live on.

Only the data is saved. The structure comes from this repository's migrations, because Supabase's own dump leaves out our
triggers on the sign-in tables, and without `on_auth_user_created` nobody new could get an account.

## Load a copy into a new project

1. Make a project in Mumbai. Check out the commit in `version.txt` and run
   `pnpm exec supabase db push --remote="$NEW"`: this makes the structure.
2. Load the data, all or nothing:
   ```sh
   { cat <<'SQL'
   SELECT format('TRUNCATE %s', string_agg(oid::regclass::text, ', ')) FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') \gexec
   SQL
     cat data.sql; } | psql "$NEW" -q -v ON_ERROR_STOP=1 --single-transaction
   ```
   **This empties the database first. Read the address in `$NEW` twice.**
3. `psql "$NEW" -At -v ON_ERROR_STOP=1 -f scripts/restore-check.sql > copy.txt; diff source.txt copy.txt` should show
   only the login `gallery_api`, and rows written while the copy was made.
4. Make the API's logins (docs/runbooks/database-roles.md).
5. In the new project's dashboard: email sending, the email templates, **Confirm email** and **Secure email change** on, authenticator apps (TOTP) on, the site address, and the Data API off.
6. Point `SUPABASE_URL`, the publishable key and `DATABASE_URL` (Railway and Vercel) at the new project. Everybody signs in again;
   authenticator apps keep working because their secrets are in the copy.

## The check every week, and the drill every quarter

**Weekly**: restore to a new project (same organisation and region, so that personal
data stays under the same rules), run `restore-check.sql` on both, compare, delete the new project. **Quarterly**: the full
way "Load a copy into a new project", timed, with the result written below.

Never point a running API at a restored copy with the real `SMTP_URL`: it would send the waiting emails again. To look at a copy
through the API, start it with `SMTP_URL=` and `RAZORPAY_URL=http://127.0.0.1:9`.

For now a person starts the weekly copy and the check. Make them scheduled jobs when production exists and there is a place to report to.

| Date | What | Size | Save | Load | Result |
|---|---|---|---|---|---|
| 2026-12-31 | Local database into a new local project | 102 tables, 204,373 rows, 163 MB | 5 s | 9 s, after 13 s for the structure | Same rows, structure, rules and grants; public pages answered the same; a new sign-up got its account |

Not tried yet: any step on hosted Supabase. Do it on staging before the first gallery.
