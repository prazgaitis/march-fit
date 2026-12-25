# 2026-12-25 Stripe refunds

Show admins when a payment has been refunded in Stripe.

- [x] Record full and partial refunds from the `charge.refunded` webhook
- [x] Show "Refunded" or "Partly refunded" with the amount to challenge admins
- [x] Take refunds off the revenue total
- [x] List the new event in the webhook setup text
- [ ] Add `charge.refunded` to each existing Stripe webhook endpoint
- [ ] After release: refund a test payment and check the label

## Notes

- A refunded member stays in the challenge and keeps their points. An admin
  removes them by hand if needed.
- Only the payment changes. The member stays "paid", so they never see a pay
  wall or get charged again. The refund lives in `refundedAmountInCents`.
- That field holds Stripe's running total for the charge. A lower total from a
  late event is ignored.
- Refunds are matched by the saved payment reference. New checkouts also put the
  challenge ID on the charge, so a refund that arrives early is retried.
- Refunds made before the event was switched on aren't filled in. Resend those
  events from Stripe.
- If a bank later rejects a refund, the label stays. This is rare, and Stripe
  tells the organizer.
