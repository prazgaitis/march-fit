# Web join flow and logged-out site

**Date:** 2026-12-21

Joining a challenge happened on a page that looked and behaved like a different
product from the dashboard, and invite links used a third design. The logged-out
home page still advertised March 2026 and said nothing about how the challenge works.

## Plan

- [x] One join page for `/challenges/{id}` and invite links
- [x] Members go straight to their dashboard; unpaid members get one "Complete payment" action
- [x] Home and sign-in send people to the most relevant challenge
- [x] Sign-in and sign-up keep the return address when switching between them
- [x] Payment confirmation in the same style, with next steps and no forced redirect
- [x] Challenge switcher in the dashboard sidebar and mobile menu
- [x] Challenge list grouped by yours / open / past
- [x] New logged-out home page
- [x] iPhone app link, shown only when `NEXT_PUBLIC_IOS_APP_URL` is set
- [x] Keep the welcome video and invite link available to members
- [x] Remove unused landing components and the duplicate home page

## Design

- Split-flap scoreboard from the iPhone app is the one signature element. Everything else stays plain.
- The points calculator uses the challenge's real scoring, and stays under bonus thresholds.
- Public data on the home page is cached, because an uptime check loads it every minute.

## Implementation notes

- `components/join/join-page.tsx` serves both `/challenges/{id}` and invite links. Private challenges without an invite say they're invite-only.
- `lib/challenge-phase.ts` decides countdowns and the home destination: running challenge, next joined, featured one to join, latest finished.
- The server guesses the date in US Central time; the scoreboard corrects itself to the visitor's own date.
- `getFeatured` is a new public query. `getPublicPaymentInfo` now returns `allowCustomAmount`, so prices read "From $30" when $30 is only a minimum.
- The home page is only the scoreboard, dates, one line and the join button. Scoring varies by challenge, so it lives on the join page. The featured challenge is cached for an hour.
- Sign-in only follows return addresses on this site. It previously accepted any address.
- "Invite friends" and "All challenges" are in the challenge switcher (sidebar) and the More menu (mobile). Tablet widths keep the user menu link.
- The welcome video moved to the dashboard until a week after the start, since members no longer see the join page.
- No QR code: there is no iPhone app link to encode yet.

### Checked

- 934 tests, lint, typecheck and production build.
- Production build in a browser: sign up, return, join a free challenge, land on the dashboard.
- Screenshots at 390 and 1440 px: signed out, non-member, unpaid, paid, invited, finished.
- Not checked: a real Stripe payment. Local data includes the live payment settings.
- Follow-up: replaced slogan headings with plain ones, used the app icon tile as the logo, and tidied the site header and dashboard sidebar.
- Sign-in, sign-up, forgot and reset password share one layout (`components/auth/auth-ui.tsx`) with the flip board. Fixed wide letters (M, W) sitting off-centre and clipping in flip tiles.
