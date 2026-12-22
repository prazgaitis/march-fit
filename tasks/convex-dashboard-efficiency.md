# 2026-12-21 Convex dashboard efficiency

Cut repeated reads and requests without adding caches or changing results.

- [x] Audit production Convex and Vercel logs
- [x] Measure dashboard queries against the March 2026 challenge (220 participants) locally
- [x] Skip the Convex token request when a visitor has no credentials
- [x] Stop verbose auth logging, which recorded session cookies
- [x] Share one challenge summary across viewers
- [x] Narrow suggestions, unread count, profile stories and home stories
- [x] Load user search results on focus
- [ ] Compare production usage after release

## Findings

- Sentry's uptime check loads `/` every minute. Each visit made a token request
  that returned 401. These were 227 of 1,001 function executions in 3.8 hours.
- Every logged workout changes a `userChallenges` row. Queries that read all
  participants re-ran for each open dashboard.

| Query | Docs before | Docs after |
|---|---|---|
| Sidebar stats | 233 per viewer | 221 shared, plus 1 per viewer |
| Suggested follows | 260 | 46 |
| Home stories | 543 | 302 |
| Unread count | 219 | 0 (only unread rows) |
| Profile stories | 610 | 249 |
| User search leaderboard | 514 on page load | 0 until focused |

Old and new results matched for each changed query on the same data.
`getDashboardData` stays for the admin page and clients still on an older build.
Set `CONVEX_AUTH_VERBOSE=1` to turn auth logging back on temporarily.
