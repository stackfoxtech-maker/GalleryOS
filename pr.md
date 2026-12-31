People can now change the email they sign in with, under **Privacy and emails → My data**. Until now a new address meant a new, empty account.

- A code goes to the old address and another to the new one. Nothing changes until both are typed in, so an open session on a lost phone is not enough to take an account.
- If the new address already has an account, the page looks the same as always and no code goes out. It never says that the account exists.
- The person stays signed in. Galleries, saves, boards and messages stay theirs. The old address is free again.
- A database trigger copies the new address to our own users table, so invitations and notices use it.

**A setting that mattered:** `enable_confirmations` was off in the local Supabase configuration. With it off, Supabase ignores the double check, and the code from the new address alone was enough. It is on now, and the setup guides say to keep "Confirm email" and "Secure email change" on in hosted projects.

One migration and one email template. Hosted projects need the template pasted in, like the sign-in one.

**Checked:** 102 unit tests, 948 database tests, all 55 end-to-end suites (one new), and the whole change in a real browser on a phone size.

**Not checked:** the settings of the hosted staging project. Phone numbers cannot be changed yet, because nobody signs in with one.
