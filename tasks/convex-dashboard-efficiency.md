# 2026-12-21 Convex dashboard efficiency

Cut repeated reads and requests without adding caches or changing results.

- [x] Audit production Convex and Vercel logs
- [x] Measure dashboard queries against the March 2026 challenge (220 participants) locally
- [x] Skip the Convex token request when a visitor has no credentials
- [x] Stop verbose auth logging, which recorded session cookies
- [x] Share one challenge summary across viewers
- [x] Narrow suggestions, unread count, profile stories and home stories
- [x] Load user search results on focus
- [x] Reuse the login token on web pages and iOS API routes
- [x] Trace the 68 GB of December egress
- [ ] Confirm the backup history and schedule in the Convex dashboard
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

## Login token reuse

Each signed-in page or API request used to ask Convex for a new token (about
240 ms on average in production logs). The server now uses the token cookie that sign-in
already sets.

- It fetches a new token when the cookie is missing or within a minute of expiry,
  at most once per request.
- API responses renew the cookie. The iOS app needs this because it never calls
  `/get-session`. No app update is required.
- If Convex rejects the cookie token (HTTP 401, before the function runs), the
  call is sent once more with a new token. Other failures are never resent.
- Sign-out clears the cookie. A session revoked elsewhere can keep working until
  its token expires, up to an hour.

`jwtCache` in `@convex-dev/better-auth` 0.10.11 is not used: it retries every
error that is not an auth error, so a failed mutation could run twice.

## December egress

Production held 4.5 GB of files and used 68.33 GB of egress by Dec 19 (UTC),
then only 0.05 GB over the next three days. The Dec 18 media recovery used 1 GB.
The remainder equals 16 downloads of the full file store. Convex bills backups
that include files as egress, and daily ones existed for Dec 12-17. Backups are
the likely cause. The full backup history has not been checked.
