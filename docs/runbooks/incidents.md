# When something goes wrong

The guides the bible asks for before launch (§36.1). `$DB` is the direct connection string of the project as `postgres`.
Write down what you see and do, with times, from the first minute: reports to the authorities and to galleries need it.

| Problem | Go to |
|---|---|
| Database lost or damaged; region down | [backup-and-restore.md](backup-and-restore.md) |
| Unlawful or intimate content reported | [Takedown](#takedown-in-time) |
| Personal data may have got out | [Data breach](#data-breach) |
| A password or key got out | [Leaked key](#a-leaked-key) |
| Payments do not show as paid | [Payments](#payments-do-not-arrive) |
| Emails do not go out | [Emails](#emails-do-not-go-out) |
| Somebody left, or an account was taken over | [Taking access away](#taking-access-away) |
| Someone wants their data deleted | [Erasure](#erasure-request) |
| Spam or harmful links | [Abuse](#abuse-of-links-and-new-galleries) |
| Search or the feed is wrong | [Search and feed](#search-and-feed) |

WhatsApp and Meta, fair tablets and the PDF render queue are in the bible's list too, but not in release 1.

## Takedown in time

The clock starts when the report arrives: **2 hours** for intimate pictures or a child, **3 hours** for unlawful content and court
or government orders, 36 hours for a formal copyright notice (our choice; a lawyer should confirm it), 7 days for the rest.

1. `/admin/moderation` and `/admin/grievances` put the legal clocks first. Everyone in trust and safety gets an email when such a report comes in, and again when time is running out.
2. Before deciding, save what you see (a picture of the page, its address, the time). Do **not** save or forward a picture of a child in a
   sexual way: note the address only, remove it, and call the lawyer about reporting it.
3. Decide **Remove**. It leaves every public page, the feed and search at once.
4. The picture file can still be opened by someone who kept its exact address. For the 2 and 3 hour cases, find it:
   `SELECT storage_key FROM media WHERE subject_id = '<id of the work or post>';` and delete it in Cloudinary with "invalidate CDN" on.
   For an order, ask the lawyer first whether the file must be kept as evidence.
5. If the gallery goes on, suspend it: `/admin/tenants`, the gallery, **Suspend**.
6. Answer the person who reported it, in the ticket. They may appeal for 30 days.

## Data breach

1. **Stop it.** One account: end its sessions (below). A gallery: suspend it. Everywhere: stop the API on Railway. A leaked key: see the next part.
2. **Keep the proof.** Copy the database (the weekly copy in the restore guide), and save the Railway, Vercel and Supabase logs before they expire.
3. **Find out what was seen.** `/admin/system/audit` for staff and platform actions; in SQL, `audit_log` for changes, exports and viewed
   bank details, and `sessions` in the `auth` schema for who was signed in from where.
4. **Tell.** The lawyer confirms what applies; the bible (§33.3) names: CERT-In within **6 hours** of noticing; the Data
   Protection Board and the people concerned, without delay. For each person: what happened, which of their data, what it can
   lead to, what we did, what they can do, whom to ask.
5. Tell the owners of the galleries concerned the same day. The contacts are theirs.
6. Afterwards write what happened, why, and what changes, without naming a guilty person.

## A leaked key

Change it first, look for misuse second. A secret that was once in Git, a chat or a screenshot counts as leaked, even if deleted.

| Secret | How to change it | What people notice |
|---|---|---|
| Database password of `gallery_api` | `ALTER ROLE gallery_api PASSWORD '<new>';`, then `DATABASE_URL` on Railway | Errors for a minute |
| Database password of `postgres` | Supabase, Database, Settings | Nothing |
| `SMTP_URL` | New credentials at the email provider, Railway, delete the old ones. Also in Supabase Auth, if it uses the same | Emails wait and go out afterwards |
| `CLOUDINARY_URL` | Make a second API key, Railway, delete the first | Pictures on open pages stop loading until the page is loaded again |
| A gallery's Razorpay key or webhook secret | The gallery: make a new key at Razorpay, then Settings, Integrations | Links that are out still take payments |
| Supabase signing keys | Supabase, Auth, Signing keys, Rotate, then revoke the old one | Everybody signs in again |
| `NFC_MASTER_KEY` | Cannot be changed without setting up every secure tag again (nfc-secure-tags.md). Until then a "Genuine tag" proves nothing: tell the galleries | Every secure tag fails |
| `FIELD_ENCRYPTION_KEY` | Below | Below |

### Changing FIELD_ENCRYPTION_KEY

It locks PANs, bank accounts, Razorpay secrets and files. It also signs the links in our emails.

1. Make a new key: `node -e "console.log(crypto.randomBytes(32).toString('hex'))"`. Save it where the owner keeps production secrets.
2. Take a copy of the database. Stop the API.
3. From this repository, after `pnpm -C apps/api build`:
   ```sh
   cd apps/api
   OLD_KEY=<old> NEW_KEY=<new> ADMIN_DATABASE_URL="$DB" node dist/tools/change-field-key.js
   ```
   It changes everything or nothing. If it names entries that do not open, they were damaged before (or `OLD_KEY` is wrong: then nothing
   opens). Run it again with `SKIP_DAMAGED=1` to leave those as they are.
4. Set `FIELD_ENCRYPTION_KEY` on Railway and start the API.
5. **Links in emails already sent stop working**: signing an agreement, opening a shared document or an invoice, stopping emails. Galleries send
   open agreements and unpaid invoices again.
6. Keep the old key as long as there are backups made with it.
7. The leaked key opens nothing without the data. If the data may be out too, this is a data breach: bank accounts and PANs were readable.

## Payments do not arrive

Money is safe at Razorpay; only the message to us is missing.

1. `/app/settings/integrations` in the gallery shows the last message and a warning when signatures were wrong.
2. **Check now** asks Razorpay about every open link and records what was paid. Without it, this happens by itself within the hour.
3. Signature wrong: make a new webhook secret there and paste it at Razorpay.
4. Nothing arrives for anyone: see whether `https://<api>/health` answers and whether something in front of the API blocks `/v1/webhooks/`.
   Razorpay repeats messages for 24 hours and then switches the webhook off: switch it on again in its dashboard.
5. If links themselves fail, `/admin/system`, switch off **Online payment links**. Links that are out still take payments, and galleries can record payments by hand.
6. Afterwards compare one day's settlement report with Payments in one gallery.

## Emails do not go out

```sql
SELECT type, count(*), min(occurred_at) AS oldest, max(attempts) AS tries, max(last_error) AS error
  FROM outbox WHERE published_at IS NULL GROUP BY type ORDER BY oldest;
```

Each email is tried 10 times, for about 17 hours in all, then given up. When the provider works again, bring back those that were given up:
`UPDATE outbox SET attempts = 0, next_attempt_at = now() WHERE published_at IS NULL AND attempts >= 10 AND occurred_at > now() - interval '3 days';`

Sign-in codes do not come this way: Supabase Auth sends them. Look at Supabase, Auth, Logs.

## Taking access away

- **Somebody leaves a gallery**: Settings, Users and access, **Remove**. It counts from their next click. Their contacts and tasks stay; give them to a colleague.
- **Somebody leaves the platform team**: `/admin/system/staff`, end their access. Then Supabase, Railway, Vercel, Cloudinary, GitHub and the
  email provider, and change every key they could see.
- **An account was taken over**: `DELETE FROM auth.sessions WHERE user_id = '<id>';` signs it out everywhere at once. The thief may still read the
  person's mail, and sign-in codes come by mail, so the mailbox has to be made safe first.
- **Everybody, now**: `DELETE FROM auth.sessions;`

## Erasure request

People do it themselves at `/me/privacy`: details held by galleries go after a day, the whole account after 7 days. A gallery does it from the contact.
Invoices and what the law requires stay for 8 years, without what is not needed.

If someone writes instead, open a ticket (`/admin/grievances`), ask them to do it while signed in, and if they cannot, check who they are first.
Copies outside the database (weekly copies, a gallery's exports) are deleted on their own date; say so in the answer.

If one is stuck: `SELECT * FROM account_deletions WHERE done_at IS NULL AND due_at < now();` should be empty an hour after the time.

## Abuse of links and new galleries

Our short links lead only to our own pages. A gallery's own links and videos on works can lead elsewhere: a report on the work brings it to
moderation. When many appear at once, `/admin/system` switches off **Links and videos on works**, **Publishing posts**, **Files in messages** or
**New galleries**, for one gallery or for everyone.

## Search and feed

Both are read straight from the database, so there is nothing to rebuild after a restore. Quality scores and the feed's counts are worked out again every hour, or at once with
`SELECT refresh_quality(); SELECT tend_feed();`. If search misses works that are published, build its indexes again; people can go on working:
`REINDEX TABLE CONCURRENTLY artworks; REINDEX TABLE CONCURRENTLY artists;`
