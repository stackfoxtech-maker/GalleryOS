Interns prepare works as drafts for somebody else to finish (S-INV-03 "INT(draft)", §6.5 "D").

The role table always said interns may draft works, pictures and links, but every such request was refused.

- An intern can add works and artists, with pictures and links, also from the Create menu and offline.
- Such a work is always a draft, without a price. Somebody else sets the availability and price, and publishes it. They find it under "Works still in draft" on the dashboard, as before.
- The intern can change it while it is a draft that is not public. After that they can read it, and the API refuses changes.
- Publishing, bulk changes, archiving and editing artists stay closed to interns.

**Tests:** 102 unit tests, all 53 end-to-end suites (one new), and the pages looked at wide and on a phone. No migration.
