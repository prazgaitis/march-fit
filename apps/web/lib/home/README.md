# Home v1

GET /api/v1/home uses the existing session cookie. Pass today as the local calendar day (YYYY-MM-DD). IDs and cursors are opaque. Responses are private and uncached. Keep additive fields optional for installed clients. Breaking changes require another version.

- home=1 selects the newest completed membership when there is no active challenge. context=1 returns the actual sync context. Never import into the selected archive.
- archive selects a completed membership by ID. Unknown selections return 404.
- filter accepts for_you, all or following. All and Following support cursor pagination.
- stories=1 returns grouped media. leaderboard=1 returns standings. profile selects a member by ID. Request one view at a time.
- 401 indicates a missing session. 503 indicates a temporary failure. X-March-Request accepts eight uppercase hexadecimal characters for diagnostics.

The legacy /api/ios GET shares the handler. Health imports still POST there. The HTTP data adapter lives in convex.ts. The web story subscription lives in use-home-stories.ts. Both share story-utils and contract.ts. Auth, writes and other web subscriptions still depend on Convex. Preserve the route tests when replacing adapters.

Activity notes always retain the plain `notes` fallback. When a document contains
member mentions, `noteParts` supplies ordered text segments. Concatenate their
`text` fields without separators to reconstruct `notes`. Only segments with a
`userId` link to a challenge profile. Never infer identities from typed @handles.
