# March Fit for iPhone

Open MarchFit.xcodeproj in Xcode. The checked-in project targets iOS 17 and later. To regenerate after changing project.yml, run `xcodegen generate` from this directory.

The app uses the existing Better Auth email and password session at https://www.march.fit. Deploy the Convex functions and web API together before testing that host. For development, change API.site in MarchFit/API.swift to the HTTPS origin of your test web deployment. Use an existing test account with a paid or free active membership. The most recently started active challenge wins if memberships overlap.

## Challenge navigation

Feed, Leaderboard and Profile are available during an active challenge. Tap a name in the feed or rankings to open that participant’s profile. Challenges shows day progress and links to the active feed. Profile → Settings shows Strava status, Apple Health sync and sign-out. Native Strava connection management is pending. Rankings use challenge points and current streaks. Profiles show earned achievements and paginated activity history.
## Apple Health

Select a development team and a unique bundle ID with HealthKit and background delivery enabled. Test on a physical iPhone. Choose Connect Apple Health and allow workout reads. The first sync includes eligible workouts since the challenge began. Sync continues for future active challenges on this device until stopped or signed out. HealthKit can delay background delivery. Opening the app or pulling to refresh retries missed workouts.

The app sends a workout UUID, local start day and minute, sport, duration and optional distance, plus the account and challenge identifiers and current local day. It uses the workout time zone when present and the phone time zone otherwise. No routes or heart rates are requested. Supported sports are running, walking, cycling, swimming, hiking, strength training, yoga, rowing and elliptical. Configure apple_health mappings with the sport strings from Health.swift if challenge names do not match the default rules.

## Device checks before release

- Verify sign-in and pagination with an active challenge and the empty state without one.
- Record a short workout with the app in the background. Confirm one scored post appears, then refresh twice and verify the score stays unchanged.
- Deny workout access and verify the feed remains usable. Stop sync and verify new workouts stay private.
- Connect Strava and confirm Health imports pause. Check existing entries before switching providers. Cross-provider matches require the same challenge, member, workout type, local day and start minute. Records missing a start minute need manual review.
- Verify a second account does not inherit the first account's opt-in.

Import is one-way. Editing or deleting a workout in Health does not update a published post.

## Google sign-in

Register an iOS OAuth client for the signed app bundle ID (default `fit.march.ios`) in the Google Cloud project used by the website. Set these target build settings in project.yml and regenerate with XcodeGen.

- `GOOGLE_IOS_CLIENT_PREFIX` is the iOS client ID with the trailing `.apps.googleusercontent.com` removed. This supplies both the full ID and its reversed callback scheme.
- `GOOGLE_WEB_CLIENT_ID` is the full web client ID that Better Auth uses as `GOOGLE_CLIENT_ID` on the target deployment. Keep the client secret on the server.

The Google SDK returns an ID token for the web client. Better Auth verifies it through the existing social sign-in endpoint and issues a session cookie. The unconfigured build hides the Google button. Verify cancellation, sign-in with an existing web account, relaunch, and sign-out with configured credentials.

Debug simulator builds accept a launch environment variable named `MARCH_API_URL` for a local test server. Device and release builds use march.fit.

## App Review preparation

People can create an account with Apple, Google, or an email address and password. Unconfigured Google sign-in stays hidden. Before enabling it, review guideline 4.8 and provide an equivalent privacy-preserving login if required. Confirm account deletion is available before adding account creation.

- Reserve fit.march.ios with the intended Apple Developer team. Enable HealthKit with background delivery, configure signing and increment CURRENT_PROJECT_VERSION in project.yml before subsequent uploads.
- Supply a dedicated reviewer login in App Store Connect. Use a private challenge with synthetic posts, rankings and achievements, no Strava connection and dates covering the entire review. Verify the reviewer can log in from a fresh install. Do not put credentials in Git.
- Publish support and privacy URLs. Confirm contact, retention, deletion, processors and Health sharing terms, then link the full policy in the app. Complete App Privacy and export compliance in App Store Connect. The bundled manifest declares UserDefaults use only.
- Review feed moderation, including reporting and blocking, and any links to paid content. Test sign-out offline and online. Complete the device checks above, archive, validate, test in TestFlight and take current screenshots.

### Draft reviewer notes

Sign in with the supplied email and password. Feed opens the active challenge. Use the filters for For You, All and Following. Tap a participant in the leaderboard to see activities and achievements. Apple Health is optional. In Profile, connect Apple Health to share supported workouts with the review challenge. Use a test device with sample workouts only. Declining access leaves the rest of the app available. Stop sync in Profile. Previously shared activities remain visible.

## Native Apple login

Enable Sign in with Apple for the fit.march.ios App ID and refresh the signing profile. The native button requests email and sends the identity token and nonce over HTTPS to Better Auth. The server checks the Apple signature, issuer, bundle audience and nonce. Changing the bundle ID requires updating the backend audience. The native token flow does not use the optional web OAuth client secret. Test a returning member, cancellation and Hide My Email on a signed device. A new Apple ID makes a new account. Apple shares the name once, to the app, which passes it on with the `start` account action. With Hide My Email the address is a relay, so it never matches an existing member and makes a separate account. The website has no Apple button. These members set a password there with Forgot password, which needs the sending domain registered under Sign in with Apple for Email Communication in the Apple developer portal.

## Reviewer challenge

Use an isolated email/password account created through normal signup. Sign in once to initialize its application user. Confirm that it has no memberships or integrations. With the intended deployment selected, run the internal mutation from packages/backend using the account's application user ID and current local date.

```sh
pnpm exec convex run mutations/challenges:seedReviewChallenge '{"reviewerId":"USER_ID","today":"YYYY-MM-DD"}'
```

This seeds a private 60-day challenge with a non-admin reviewer, three fictional members, four workouts and an achievement bonus. The start date limits Health backfill. Repeating the command returns the existing challenge without extending its dates. Verify membership, dates and feed before each submission. Use synthetic Health samples only. The reviewer account is shared and previous imports persist.
