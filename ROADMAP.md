# March Fit roadmap

Updated December 21, 2026 · Target season March 2027

Our goal is friendly competition people trust. Members should be able to join, log a workout once, understand their score and cheer each other on from either web or iPhone.

## Already on main

The iOS app has native feeds, stories, leaderboards, challenge history, profiles and settings. Apple Health and Strava can be connected together ([#292](https://github.com/prazgaitis/march-fit/pull/292)). Logging and social interactions landed in [#293](https://github.com/prazgaitis/march-fit/pull/293). [#294](https://github.com/prazgaitis/march-fit/pull/294) added the forum under Challenges, competition details, workout management and opt-in push support. App Store availability and live push delivery are separate milestones.

## Now — get a build into members’ hands

- [ ] Install the latest signed build on a physical iPhone. Test Apple and Google sign-in, returning accounts, sign-out and the off-season experience.
- [ ] Use the private test challenge to log, edit and delete a workout, post a story, comment, poke and reply in the forum. Confirm the web app reflects each change.
- [ ] Test Apple Health authorization and background imports on device. Record one workout through both Apple Health and Strava, retry the sync and confirm one scored activity. Check that two separate workouts on the same day survive.
- [ ] Configure Apple Push Notification service (APNs) signing and credentials. Verify opt-in, delivery, inbox navigation and sign-out on device and TestFlight. Hide the option if delivery is unavailable at launch.
- [ ] Distribute a TestFlight build, triage tester feedback and verify the reviewer account, demo challenge, privacy disclosures, account deletion and reporting flows before App Store submission.

## Before March — make scoring fair and operations predictable

- [ ] Review last season’s disputed activities. Publish examples for high vs. low intensity cardio and clarify which breaks count toward duration. Show the guidance during logging.
- [ ] Test the flag, correction and appeal process with organizers. Confirm that edits update points and standings and that members can understand the result.
- [ ] Evaluate heart rate and age as optional context for reviewers. Check for unfair outcomes for members without wearables before considering any scoring change.
- [ ] Rehearse a busy challenge day. Measure Convex calls, bandwidth and storage by source, including MCP and background jobs. Verify Cloudflare media delivery, set a budget and document what to do if usage spikes.
- [ ] Confirm the season’s participation and donation policy. Test joining without a donation if contributions remain voluntary.

## Try one new game idea

Pilot one option in the test challenge. Ask members whether it made them more likely to participate or cheer for someone else. Keep the main standings unchanged during the pilot.

- **Comeback week** — recognize members who beat their own previous week’s active-day count.
- **Club relay** — small teams pass a baton when different members log an activity. Each person contributes at most once per day.
- **Photo finish** — highlight close leaderboard races in the final weekend without changing points.

## Later

- Tune For You ranking on the server using member feedback and feed diversity. Keep scoring and ranking changes independent of iOS releases.
- Improve organizer reporting, moderation, challenge templates and reusable activity types.
- Review Better Auth account sync, Strava and Stripe reliability, MCP authentication and Convex upgrades. Keep mobile contracts independent of the database provider.
- Revisit additional import sources, public challenge discovery, a marketplace and localization after the season.

## Keeping this current

Update this file when a priority changes or a milestone ships. Link the merged PR and record any remaining rollout checks. Keep implementation checklists in [tasks](tasks/).
