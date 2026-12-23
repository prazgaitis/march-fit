# Show what Apple Health sync found

**Date:** 2026-12-22

Settings said sync failed, or was complete, without saying which workouts it had seen.

- [x] Show how many workouts were found since the challenge began, and what happened to each
- [x] Name workout types that aren't supported instead of skipping them silently
- [x] Tell "no workouts yet" apart from "March Fit can't see your workouts"
- [x] Report the real error when Health can't be read
- [x] Retry only the workouts that failed

## Notes
- Health never reveals whether read access is on. The sync looks back 30 days: any older workout proves access works.
- The saved query position is replaced by a list of accepted workout IDs, so each sync can show a full count. The server still rejects duplicates.
- HIIT, core, cross training and similar types are not mapped to a challenge category yet, because that decides how they score.
