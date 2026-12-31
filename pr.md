## What
An artist who was entered twice can become one entry (S-ART-01, "merge suggestions").

- The artist list shows pairs that may be the same person: the same or nearly the same name, and no different birth years. Nothing merges by itself.
- The merge page shows both entries and asks which one to keep. From an artist's record any other entry can be chosen by hand, for names that differ a lot.
- Works, pictures, links, CV, files, draft agreements, printed codes and followers go to the kept entry. Its empty facts are filled in from the other one, notes are joined, and the other name is kept under "other names".
- An entry with signed agreements, payouts or a bank account never goes into another one, because those papers name the person they were made with. If both have such papers, they cannot be merged.
- The activity log says who merged what.

## How
`merge_artists` does it in one step inside the database. The API's own login still cannot delete an artist.

## Limits
- It cannot be undone; the page says so.
- The public page of the entry that went away is no longer there if no other gallery uses it. Printed codes lead to the kept artist.

## Checks
- 21 new database tests, 969 in total; 102 unit tests.
- 55 end-to-end suites. Two of them first failed because midnight in India passed during the run (a month and a weekday changed between two steps); both passed when run again.
- Looked at the list and both merge pages, wide and on a phone.
