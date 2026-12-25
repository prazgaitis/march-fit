# Rose accent on the website

**Date:** 2026-12-25

Switch the website's accent from gold to rose so it matches the iPhone app.

## The color rule

- **Rose** (`primary`, `#E39AAD` with `#192030` text): buttons, links, selected tabs, focus rings, highlights.
- **Gold** (`gold`, `#ECD078`): points, bonuses, ranks, streaks, awards. As in the app, also countdowns, pinned posts and PR Week.
- **Amber** (Tailwind `amber-*`): warnings, pending, unpaid and unsaved states only. Bronze medals also use dark amber.
- **Red** (`destructive`): deleting and errors.

## Checklist

- [x] Change the shared tokens in `globals.css` and add a `gold` token
- [x] Logged-out pages, sign-in and join flow
- [x] Dashboard, leaderboards, profile, forum and mini-games
- [x] Admin pages
- [x] Wrapped slides, share card and link preview image
- [x] Account for every remaining yellow or amber use
- [x] Tests, types, lint and build

## Notes

- The site is always dark, so only the dark values of the app's colors are used.
- `PointsDisplay` lost its `hasBonuses` prop: it only picked between two golds.
- Left alone: the logo, the two-color ribbon line, chart and category colors, and the older indigo links and highlights.
- Emails use indigo, not gold, so they did not change.
