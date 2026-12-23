# Backend maintenance

**Date:** 2026-12-23

Tidy up how the backend and web app check who is making a request.

- [x] Use the same checks across mutations, actions and queries
- [x] Confirm new accounts by email
- [x] Server pages load data as the signed-in person
- [x] Tests cover new functions automatically

## Notes
- Maintenance functions are internal and still work with `npx convex run`.
- The HTTP API checks its own keys, so it uses internal copies of the queries.
- New public queries need a check, or an entry with a reason in `apps/web/tests/api/access-control.test.ts`.
