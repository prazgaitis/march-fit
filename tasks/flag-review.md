# Flag review and sus score

December 27, 2026. Give agents everything needed to suggest a decision on a flag, and find unusual activities nobody flagged. Backtested on March 2026.

- [x] `get_flagged_activity` returns the rule, heart rate, recording, photos, comments, same-day activities and similar past decisions
- [x] `decide_flagged_activity` saves a correction, message, note and resolution together
- [x] Sus score (0-100) with reasons, for admins only
- [x] `list_unusual_activities`, and an Unusual tab on the admin Flagged page
- [x] Refuse invalid dates in admin edits
- [x] Backtest both on March 2026
- [ ] Look at the Unusual tab on the live site
- [x] Score list and review evidence checked against live data

## How the score works

It is worked out when an admin looks, from the activity, the member's day and the challenge's minimum daily points. Nothing is stored, and members never receive it. A high score doesn't flag the activity or notify anyone.

Signals: many days' worth of points, 90+ minutes, long high intensity with no heart rate or a low one, a very big day, and logging 3+ days late. Imported workouts count for less. Having no photo, or being larger than the member's usual, barely predicted corrections, so neither is used.

## Backtest: score

9,716 activities. The signals and weights came from March 1-15 only. The cutoff of 60 was chosen after seeing both halves.

| | Listed | Points lowered by an admin | Of those, listed |
|---|---|---|---|
| March 1-15 | 45 | 16 | 9 |
| March 16 on | 49 | 11 | 6 |

About 2.6 a day. It can't see wrong dates, wrong bonuses or whether something counts as exercise, so member flags are still needed.

## Backtest: suggested decisions

A separate reviewer saw 74 flags in time order, with names removed, only earlier decisions shown and the outcomes hidden.

- Same type, date and points as the admin: 58 of 74. Leaving out 13 where the flag stated the answer: 45 of 61.
- By stated confidence, also without those 13: high 27 of 29, medium 17 of 24, low 1 of 8.
- Differences: six judgement calls about chores, four where it asked for heart rate or proof before lowering, six others.
- Most older photos could not be loaded, and rules may have been edited since.

Notes: hand-typed imports are now marked for new workouts, shown as `recording.enteredByHand`.
