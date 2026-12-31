## What
The last two gaps from the check of every Release 1 screen.

**Email alerts for owners (S-SET-06 "alert rules").** On the Security page an owner chooses what all owners hear about by email:
- bank details approved, or online payments connected or disconnected (on from the start)
- somebody invited, a role changed, or support let in
- data, reports or tax files downloaded
- prices changed

What happens within five minutes comes in one email. It says who and how often, with a link to the log, and no names of works, buyers or amounts. A change to the alerts themselves is logged and always emailed, so nobody can quietly turn them off; it also asks for a recent sign-in.

**Picture size on the artworks page (S-PUB-02 "grid density").** Small, medium or large. The choice is in the address and stays with filters, sorting and pages.

## How
A trigger on the activity log raises the alert, so whatever is logged can be heard of, whichever part of the system wrote it.

Search engines now index only the plain artworks page and one page per medium; sorted copies were indexable before.

## Checks
- 12 new database tests, 981 in total; 103 unit tests; all 56 end-to-end suites passed.
- Looked at both pages, wide and on a phone.
