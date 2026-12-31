The full export explains itself and has the attached files (PLT-013, S-SET-07).

**Fixed: the full export contained the payment provider's secret keys in plain text.** It opened every sealed column, those of connected services too, although a key must never be shown again after it is saved (S-SET-04). Only an owner can make a full export, and nothing is deployed, so no real key got out. The keys are now never read for an export.

- **`schema/tables.csv`** says what each table holds and how many records it has.
- **`schema/columns.csv`** says for every column what it holds, which record it links to and which values it can have. It is read from the database, so it cannot fall behind. A test fails when a new table has no description.
- **`files/`** has the files kept with works, artists and contacts, and those sent in conversations. The first kind came out as unreadable text before; the second was missing.
- One damaged file no longer stops the export. The table says which file could not be opened.

**Limits:** up to 200 MB of attached files, the newest first; the table says which were left out. Images stay links. Papers sent for verifying the gallery are not included.

**Tests:** 102 unit tests (3 new), 926 database tests, all 52 end-to-end suites. They check that the description matches the files, that every attached file opens, and that no key is in the zip.
