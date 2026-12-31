Age check and consent per purpose at sign-up (S-PUB-21).

- **After the emailed code**, someone new says whether they are 18 or older. Only then can they use the account. The page comes after the code, so only the owner of the address learns whether it has an account.
- **Under 18: blocked.** They cannot answer again, nothing else opens, and the account and its email address are deleted after one day. They can still send a complaint. We keep the answer, not a date of birth.
- **Consent per purpose.** Accepting the terms is recorded with the version of the wording. Remembering which posts someone has seen is now a separate choice, off unless they tick it. It can be changed under "Privacy and emails", and switching it off forgets everything at once.
- **What brings you here:** collecting, a gallery or being an artist. It only decides which page opens next and is not kept.
- **The enquiry form** also creates accounts, so it asks for the same confirmation.
- The privacy notice draft says all of this.

The API enforces it, not only the pages.

**Fixed on the way:** creating a gallery, sending an enquiry and accepting an invitation did not check that the session was still open, so a signed-out token kept working there until it ran out. They check it now, and the database layer refuses any person without a session.

**Changes for people:** everyone with an account is asked once at their next visit. A post's "seen" count now holds only people who allow it; the posts page says so.

**Not in here:** sign-in with Google or Apple (needs an app registered there), codes by SMS (needs a provider), passkeys, and parental consent for under-18s, who are blocked instead.

**Tests:** 99 unit tests, 926 database tests, all 52 end-to-end suites (one new), and sign-up, second factor and the main path in a real browser.
