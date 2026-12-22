# 2026-12-21 Payment reliability

Make Stripe confirmations work and stop trusting unsigned ones.

- [x] Verify webhooks with async crypto and reject missing or wrong signatures
- [x] Handle expired and failed checkouts
- [x] Record the amount actually paid
- [x] Let members resume a cancelled checkout from their invite link
- [x] Restrict payment settings, history and totals to challenge admins
- [x] Require a webhook secret before saving a priced challenge
- [ ] After release: confirm Stripe reports successful webhook deliveries
- [ ] Compare the 19 pending March 2026 payments, and amounts, with Stripe
- [ ] Set STRIPE_ENCRYPTION_KEY in production, then re-enter the Stripe keys

## Notes

The synchronous signature check always throws in Convex's runtime, so payments
were only confirmed when the member returned to the confirmation page. That page
stored the minimum price rather than the amount paid. All 212 completed March
2026 payments are recorded at exactly $30.

Existing challenges without a webhook secret still confirm payments through the
confirmation page. The rule applies the next time their settings are saved.
Refunds still have to be reflected by hand until the policy is decided.
