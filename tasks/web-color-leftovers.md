# Website color leftovers

**Date:** 2026-12-25

Remove what was left of the old indigo and purple look after the switch to rose, and fix visual faults on the pages that change never rendered. The color rule is in [web-rose.md](web-rose.md).

## Checklist

- [x] Links and mentions inside posts, own leaderboard row, spinners, unread dots, feedback and forum accents
- [x] Points, badges and bonuses in gold (activity types, profile, achievements, mini-games, admin)
- [x] Readable text on red badges and buttons
- [x] All emails: navy background, rose accent, lighter grey text
- [x] Share card and Wrapped slides
- [x] Render member, admin and signed-out pages at 390px and 1280px and fix faults

## Notes

- Emails and the share card can't read theme tokens, so they use the same colors as hex.
- `zinc-500` is redefined slightly lighter in `globals.css`, because the Tailwind default is too dim on navy. Small text that used `zinc-600` now uses it too.
- `color-scheme: dark` is set so date pickers and select lists are drawn dark.
- On phones, admin tables scroll sideways, and the flagged, feedback and email screens stack the list above the detail.
- The share card showed the day before the activity in US time zones, because a date-only value was formatted in local time. It now uses UTC.
- Kept: category and chart colors that must differ from each other, and "Night" in the time-of-day slide.
- Email sequences already saved in a challenge keep the HTML they were created with. Only new ones, and emails built when they are sent, get the new colors.
- There is no light mode: `layout.tsx` always sets `dark`.
