## What

<!-- What changes and why. Link the issue. -->

## Bible reference

<!-- Sections, screens (S-...) or register items this implements. Note any departure and its ADR. -->

## Checklist

- [ ] New tenant tables have RLS enabled and forced, a policy, grants, and a test that another tenant sees nothing
- [ ] `pnpm typecheck`, `pnpm build` and `pnpm db:test` pass
- [ ] No secrets, keys or `.env` files committed
- [ ] ADR added if this departs from the bible
