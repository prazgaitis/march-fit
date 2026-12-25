# Shared challenge admin checks

**Date:** 2026-12-24

Use one shared helper for challenge admin checks, instead of a copy in each file.

## Checklist

- [x] Move the copies in mutations and queries to `lib/challengeAdmin.ts`
- [x] Use it in the API mutations, which are given a user
- [x] Use it to pick who gets admin notifications
- [x] People who rejoin by paying start as regular members
- [x] Tests for each group
- [x] Types and lint

## Notes

- `requireChallengeAdmin` is for signed-in callers and returns the user and challenge.
- `isChallengeAdmin` takes a user, for callers without a session or with their own error message.
- `hasActiveAdminRole` is for code that already has the participation row.
