# 2026-12-14 For You ranking

- [x] Inspect historical ranking and candidate selection.
- [x] Rank the same 200 recent activities on web and iOS before loading the first 30 iOS cards.
- [x] Space out authors and make room for recent posts when competitive alternatives exist.
- [x] Verify both queries against local Convex and run automated tests.

## Offline evaluation

Replayed the March 2026 challenge at six-hour intervals from March 2 00:00 UTC through March 31 18:00 UTC. Each of 211 authors was treated as a viewer at each of 120 times. For each sample, take the most recent 200 nondeleted activity records by creation order and apply the saved content and engagement score, time decay, follow boost and affinity boost. Compare the score sort to orderForYou on those same candidates.

These 25,320 simulated lists use end-of-challenge scores and relationships, exclude tag and repost injections, and weight every author equally. They measure list composition, not actual engagement or historical impressions.

| Metric | Score sort | New order |
| --- | ---: | ---: |
| Top five with an activity from the last hour | 62.67% | 93.45% |
| Top ten with adjacent posts by one author | 25.56% | 0.012% |
| Top ten with three or more posts by one author | 17.61% | 1.59% |
| Mean followed posts in the top ten | 1.38 | 1.30 |

The replay predates the follow-up change to halve social boosts every 36 hours and score reposts from raw activity scores.
