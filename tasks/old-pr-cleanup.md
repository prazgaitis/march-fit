# Old PR cleanup

**Date:** 2026-12-25
**Description:** Small fixes from stale open PRs that still applied to main, written fresh.

- [x] People who left no longer count toward the sidebar rank and totals, the profile rank, or the admin overview and participant count (from #249)
- [x] Imported HIIT workouts go to a challenge's own HIIT activity type when it has one (from #221)
- [x] Feedback queries return the structured "unauthenticated" error (from #165)

## Notes

- HIIT is matched by name, like Yoga or Rowing. A challenge's own mapping still wins, and Hi/Lo-Intensity types still go by heart rate.
- Wrapped still counts people who left. It also has to handle a viewer who left, so it was not changed here.
