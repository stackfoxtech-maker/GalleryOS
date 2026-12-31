What to do when something goes wrong: the guides that the bible requires before launch (§36.1), and the one tool they were missing.

**Guide**, `docs/runbooks/incidents.md`: takedowns inside the legal clocks, a data breach, a leaked key, payments that do not arrive, emails that do not go out, taking access away, erasure requests, abuse, search and feed. WhatsApp, fair tablets and the PDF queue are in the bible's list but not in release 1.

**Tool**, `tools/change-field-key`: until now there was no way back if `FIELD_ENCRYPTION_KEY` leaked. It encrypts all PANs, bank accounts, Razorpay secrets and files again under a new key.

- It changes everything or nothing. With the wrong old key it changes nothing.
- It lists entries that were already damaged and leaves them out only when told to.
- After a key change, links in emails already sent stop working (agreements to sign, shared documents, invoices). The guide says so.

**Checked** on a separate copy of the local database: 1,031 sealed entries opened with the new key and held the same content as before; a wrong key changed nothing. The other 1,471 entries were damaged on purpose by earlier tests, and stayed as they were. The guide's SQL was run there too. 102 unit tests pass.

**Not checked:** steps in the dashboards of Supabase, Railway, Cloudinary and Razorpay. A lawyer should confirm the reporting duties and times.
