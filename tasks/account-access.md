# Check who is calling the backend

**Date:** 2026-12-23

Every backend function should check who is calling before it changes or returns private data.

- [x] Members can only change their own profile, and never the email
- [x] Setup, repair and cleanup scripts can only be run from the command line
- [x] Creating and merging accounts is server only, and no longer accepts a role
- [x] Activity types, achievements, badges and weekly awards need a challenge admin
- [x] Shared categories need a site admin
- [x] Strava tokens never leave the server
- [x] Notifications, connections, exports, flagged workouts and email lists are only shown to the people allowed
- [x] A test fails if a public mutation or action has no caller check

## Notes
- Internal functions still work with `npx convex run`, so the script commands are unchanged.
- The HTTP API checks its own API key, so it uses internal copies of the achievement and flagged workout functions.
- Anyone can create a challenge and become its admin. Checks must therefore cover the challenge the data comes from.
