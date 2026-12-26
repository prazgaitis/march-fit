# Skip previews for iPhone-only changes

December 26, 2026. Every PR preview uses one of the Convex team's 40 deployments, and the limit was reached.

- [x] Skip the preview when a branch only changes `apps/ios` or `tasks`
- [x] Always build production, and build if the check itself fails

## Notes

- Convex deletes previews by itself five days after they're made, so no cleanup job is needed.
- The check is `scripts/deploy/skip-preview.sh`, set as `ignoreCommand` in both `vercel.json` files.
