# App Store readiness

**Date:** 2026-12-23

What Apple asks for before the iPhone app can go on the App Store: deleting an
account in the app, reporting and blocking people, and public privacy and
support pages.

## Delete account

- [x] Settings → Delete account, with a confirmation, also for people with no challenge
- [x] Sign-in, profile and leaderboard places go at once; workouts, photos, comments and posts follow in batches
- [x] Strava is disconnected, and uploaded media is removed from storage with retries
- [x] Challenges they created pass to another admin, then to whoever joined first
- [x] An old session can't bring the account back; the same email can sign up afresh
- [x] Support can delete an account for someone without the app: `mutations/accountDeletion:deleteForMember`

Payment records stay, without the email address. The user row stays as "Deleted
member" so replies and finished mini-games still work.

## Report and block

- [x] Report a comment, forum post or person. Reports arrive with feedback for challenge admins, never for the person reported
- [x] Block hides workouts, comments and posts both ways, ends follows, and stops pokes, tags and notifications
- [x] Leaderboards still show everyone, and challenge admins still see members who blocked them
- [x] Settings → Blocked people
- [x] Challenge admins can delete any comment

## Pages

- [x] `/privacy` and `/support`, linked from the home page, sign-up and the app
- [x] Website error recordings hide text and media, to match the privacy page

## Support mail

- [x] `POST /support/inbox` checks the signature and forwards mail for the support address
- [ ] Turn on receiving for the domain, add its MX record, and set `SUPPORT_FORWARD_TO` and `SUPPORT_WEBHOOK_SECRET`

## Notes

- Files in `packages/backend/actions` need `"use node"`, or the deploy is refused. Tests and the type check don't catch this.
- Older media whose host has no API credentials here can't be removed automatically.
- Sign in with Apple gives the server no token to revoke, so the app tells people where to remove it themselves.
