How to get the database back when something goes wrong (PLT-019, bible §24.12), with a check that a restored copy is complete.

- `docs/runbooks/backup-and-restore.md`: what must be switched on before the first real gallery, which way back to choose, restoring in place, the weekly copy outside Supabase, loading a copy into a new project, and the weekly and quarterly checks.
- It covers what a jump back in time breaks: invoice numbers already sent to buyers, people who asked to be deleted, access that was taken away, payments, and emails sent twice.
- `scripts/restore-check.sql` lists row counts, structure, triggers, access rules and grants, so two databases can be compared with `diff`. It only reads.

**Two things for the owner to decide or know**

- The bible asks for 35 days of point-in-time recovery. Supabase offers 28 at most. The guide fills the gap with weekly copies kept for 5 weeks.
- Supabase's own dump leaves out our triggers on the sign-in tables. Restored that way, new people would get no account. The guide builds the structure from the migrations instead.

**Checked with a real drill, locally:** 102 tables with 204,373 rows saved in 5 s and loaded into a new, empty project in 9 s. The check gave the same result on both, public pages answered the same through a second API, a new sign-up got its account, and the step that moves document numbers forward worked.

**Not checked:** any step on hosted Supabase. That should be done on staging first.
