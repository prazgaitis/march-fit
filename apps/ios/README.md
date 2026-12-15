# March Fit for iPhone

Open MarchFit.xcodeproj in Xcode. The checked-in project targets iOS 17 and later. To regenerate after changing project.yml, run `xcodegen generate` from this directory.

The app uses the existing Better Auth email and password session at https://march.fit. Deploy the Convex functions and web API together before testing that host. For development, change API.site in MarchFit/API.swift to the HTTPS origin of your test web deployment. Use an existing test account with a paid or free active membership. The most recently started active challenge wins if memberships overlap.

## Challenge navigation

Feed, Leaderboard and Profile are available during an active challenge. Tap a name in the feed or rankings to open that participant’s profile. Your own profile includes Apple Health sync, a link to Strava settings and sign-out. Rankings use challenge points and current streaks. Profiles show earned achievements and paginated activity history.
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

The Google SDK returns an ID token for the web client. Better Auth verifies it through the existing social sign-in endpoint and issues a session cookie. The unconfigured build displays a setup message on tap. Verify cancellation, sign-in with an existing web account, relaunch, and sign-out with configured credentials.

Debug simulator builds accept a launch environment variable named `MARCH_API_URL` for a local test server. Device and release builds use march.fit.
