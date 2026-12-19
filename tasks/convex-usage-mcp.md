# 2026-12-18 Convex usage and MCP auth

- [x] Upgrade Convex and check deployment usage
- [x] Reuse MCP identity within each request and throttle last-used writes
- [x] Index single-author feeds and share repeated page reads
- [x] Run tests and smoke-test local Convex
- [ ] Compare production usage after release under similar traffic

From packages/backend with the production project selected, use
`pnpm exec convex deployment usage --prod --json` for daily and calendar-month totals.
Check `pnpm exec convex deployment usage-limits list --prod` before configuring alerts.
Prefer warning-only thresholds so a spike during March does not shut down the challenge.
Track database I/O separately from egress and function calls. Calendar months may
differ from the invoice period. Multi-author Following still filters the challenge index.
