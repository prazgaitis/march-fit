# 2026-12-23 Invite flow

Fix what happens after someone accepts an invite, and how an invite looks when it's sent.

- [x] App: show a joined challenge before it starts, with its dates, who's in and Invite friends
- [x] App: list upcoming challenges under Challenges, including while another one is running
- [x] Website: offer the iPhone app after joining a free challenge, as the payment page does
- [x] Links: preview with who sent the invite, the challenge and its dates
- [ ] Set `NEXT_PUBLIC_IOS_APP_URL` in Vercel to the public TestFlight link, later the App Store one
- [ ] Send an invite in Messages and check the preview

## Notes

- `/api/v1/home` returns `upcoming`. The app sends `upcoming=1` to open on the next challenge; builds without it still open on the last season.
- `/api/v1/account` has a `roster` action, and invites work for upcoming challenges.
- Link images are drawn by `apps/web/lib/share-image.tsx`, using the font and icon in `apps/web/assets`.
- Invite links still open the website, where people join and pay.
