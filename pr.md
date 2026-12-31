The two features missing from **Import and export** (S-SET-07). Both are off until an owner switches them on, and changing either asks for a new sign-in code.

**Regular copies.** Every week or month a full export is made ready and its owner gets an email. It can be downloaded for seven days, only by that person, and only with a recent sign-in. If they no longer may export, the next owner gets it.

**How long contacts are kept.** After 1, 2, 3, 5 or 8 years without anything happening, contacts are deleted with their conversations and notes.

- The page says how many contacts each choice would delete today.
- Deleting starts seven days after the choice, so a mistake can be taken back.
- Contacts stay while the law makes the gallery keep something, something is still open with them, or they agreed to news.
- Each deletion is in the audit log.

One migration: table `data_rules`, column `exports.scheduled`, and an hourly job.

**Checked:** 102 unit tests, 943 database tests (17 new, one for each reason to keep a contact), all 54 end-to-end suites (one new). The page was looked at wide and on a phone size.

**Not checked:** speed with many thousands of old contacts. A copy is still built while it downloads, so nothing is stored.
