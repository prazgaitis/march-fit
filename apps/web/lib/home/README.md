# Home v1

GET /api/v1/home uses the existing session cookie. Pass today as the local calendar day (YYYY-MM-DD). IDs and cursors are opaque. Responses are private and uncached. Keep additive fields optional for installed clients. Breaking changes require another version.

- home=1 selects the newest completed membership when there is no active challenge. context=1 returns the actual sync context. Never import into the selected archive.
- upcoming=1 with home=1 leaves the challenge empty when a joined challenge is still to come, so the app can open on `upcoming` instead of an old season.
- archive selects a completed membership by ID. Unknown selections return 404.
- filter accepts for_you, all or following. All and Following support cursor pagination.
- stories=1 returns grouped media. leaderboard=1 returns standings. profile selects a member by ID. Request one view at a time.
- X-March-Build carries the iPhone build number. Builds below `minimumApp.build` in app-version.ts get 426 with a link, and the app shows an update screen. Raise it only when older apps can't work.
- 401 indicates a missing session. 503 indicates a temporary failure. X-March-Request accepts eight uppercase hexadecimal characters for diagnostics.

The legacy /api/ios GET shares the handler. Health imports still POST there. The HTTP data adapter lives in convex.ts. The web story subscription lives in use-home-stories.ts. Both share story-utils and contract.ts. Auth, writes and other web subscriptions still depend on Convex. Preserve the route tests when replacing adapters.

Activity notes always retain the plain `notes` fallback. When a document contains
member mentions, `noteParts` supplies ordered text segments. Concatenate their
`text` fields without separators to reconstruct `notes`. Only segments with a
`userId` link to a challenge profile. Never infer identities from typed @handles.

## Social actions

The iOS app posts JSON to `/api/v1/social` using the same session as Home.
Each message supplies an action, the challenge ID and the device's local
calendar day. The server resolves the actor and validates challenge membership.
Deploy the backend and web route before distributing the app.

Replies use the existing flat comment thread and a leading member mention.
Story creation logs a scored activity with a photo. Images upload directly to
Cloudflare with a one-time URL. Test writes with a dedicated challenge and two
test accounts. Check notification delivery, follow changes, a poke, a reply,
author deletion, and single scoring after posting a photo workout.
