# Repair the nightly website tests

**Date:** 2026-12-24

The nightly Playwright run failed on every night GitHub still lists (April 11 to June 2), then GitHub
switched it off for inactivity.

- [x] Find out why the runs failed
- [x] Replace the tests with a small suite that matches the current website
- [x] Stop creating accounts, and delete the activity that's logged
- [x] Say which settings are missing instead of skipping or timing out
- [x] Remove the committed `e2e/.env`
- [x] Make `pnpm e2e` work again
- [ ] Owner: set up the test account, challenge and secrets listed in `e2e/README.md`
- [ ] Owner: switch the workflow back on, and check one full run

## Notes

- The password was blank in both the GitHub settings and `e2e/.env`. The sign-in and sign-up forms won't send without one, so both tests waited until they timed out. Tests that needed a challenge ID were skipped for the same reason.
- `pnpm e2e` did nothing, because `e2e/` isn't part of the workspace.
- The signed-in tests keep no traces or screenshots. The repository is public, so its uploaded files are too.
- Dropped: signing up a new account, the three accounts that logged more points every night, and the category leaderboard check, which needed a real member's password.
- Deleting an activity hides it but keeps its database row, so one hidden row is added per night.
- Not run yet: the signed-in steps, which need the test account. They were written from the code.
