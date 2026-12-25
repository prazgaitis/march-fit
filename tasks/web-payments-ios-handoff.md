# 2026-12-21 Web payments and iPhone handoff

Owen emails members, they join and pay on march.fit, then the web app sends them
to the iPhone app. The iPhone app never sells, prices or links to a payment.

Status: proposed. Nothing here is built.

## Flow

1. Owen's email links to the March Fitness 2027 page on march.fit.
2. The member signs up or signs in, then pays with the existing Stripe checkout.
3. The confirmation page says "You're in" and offers the iPhone app.
4. They sign in to the app with the same login and see the challenge countdown.

The automatic welcome email is sent after payment and repeats the app link.

## 1. Make web payments reliable

- [ ] Verify webhooks with `constructEventAsync` (`packages/backend/http.ts:111`).
      The current synchronous call throws in Convex's runtime, so a challenge
      with a webhook secret rejects every event.
- [ ] Reject events when no webhook secret is set. Today they are trusted
      unverified, so a forged request could mark someone paid. Require the
      secret before payments can be switched on.
- [ ] Handle expired checkouts. The handler never reads their challenge ID, so
      members stay "pending". Only the latest unpaid checkout may change status.
- [ ] Let someone who cancels checkout resume from the invite page. It currently
      says "You're already in!".
- [ ] Test: paid, cancelled, expired, duplicate event, forged event, closing the
      tab before returning from Stripe.

## 2. Emails

- [ ] Owen's announcement: one button to the join page. No app link, so people
      don't install before they have joined.
- [ ] Post-payment welcome email: add the app link, "use the same login", and a
      real dashboard link. The default button currently points to `#`.

## 3. App prompt on the web (paid members only)

- [ ] One setting for the app link. All prompts stay hidden until it is set;
      it can hold a TestFlight link first and the App Store link later.
- [ ] Confirmation page: replace the two-second redirect with "Get the iPhone
      app" and "Continue on web". Show a QR code on desktop, no prompt on Android.
- [ ] Dashboard: "Get the iPhone app" step in the Getting Started checklist,
      dismissible. This is better than a notification, which is buried by likes
      and comments.
- [ ] Safari's built-in app banner once the App Store page exists.

## 4. iPhone app

- [ ] Show joined challenges that haven't started, with a countdown. The app only
      loads challenges whose start date has passed, so someone who pays in
      February would see nothing.
- [ ] Unpaid member: "Your registration isn't complete" with no price, link or
      pay button. Today logging fails with a generic error.
- [ ] No challenge: a plain empty state, with no join or pay prompt.
- [ ] Return registration status from the server so the wording can change
      without guessing in the app.

## 5. App Review

Checked against Apple's guidelines on 2026-12-21.

- Having no payment in the app lowers the risk but is not an exemption. The free
  companion rule (3.1.3(f)) covers VoIP, storage, email and web hosting only.
  The multiplatform rule (3.1.3(b)) expects an in-app purchase option too.
- Best argument: the fee is entry to a real-world fitness event (3.1.3(e)), and
  the app itself is free. Apple may disagree because the leaderboard is digital.
- Launch in the US store only. Apple's ban on directing people to other payment
  methods does not apply there. Emails about payment are allowed everywhere.
- Prizes: contest rules must be in the app and say Apple is not a sponsor
  (5.3.2). Have someone qualified check paid entry plus prizes under state law.
- [ ] Reviewer account already registered in a demo challenge, with notes that
      registration happens on the web.

## Decisions

- [ ] 2027 price, and whether it is a fee or a voluntary donation.
- [ ] Whether entry fees fund prizes.
- [x] Refund policy: a refunded member stays until an admin removes them. See
      `stripe-refunds.md`.

## Order

1. Section 1, before any live payment.
2. Sections 2 and 3, then a real low-value payment and refund.
3. Section 4 and 5, before the App Store submission.
4. Owen sends the announcement once the live payment test passes. The app does
   not need to be approved first.
