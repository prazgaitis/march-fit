import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type Stripe from "stripe";
import type { Id } from "./_generated/dataModel";
import { decryptKey, verifyWebhookSignature } from "./lib/stripe";
import { authComponent, createAuth } from "./auth";
import { apiV1Router } from "./httpApi";
import { forwardSupportEmail, isSignedWebhook, supportEmailId } from "./lib/supportInbox";

const http = httpRouter();
const STRAVA_OBJECT_TYPES = new Set(["activity", "athlete"]);
const STRAVA_ASPECT_TYPES = new Set(["create", "update", "delete"]);

type StravaWebhookPayload = Record<string, unknown> & {
  object_type: "activity" | "athlete";
  aspect_type: "create" | "update" | "delete";
};

function isStravaWebhookPayload(value: unknown): value is StravaWebhookPayload {
  if (!value || typeof value !== "object") {
    return false;
  }

  const payload = value as Record<string, unknown>;
  return (
    typeof payload.object_type === "string" &&
    STRAVA_OBJECT_TYPES.has(payload.object_type) &&
    typeof payload.aspect_type === "string" &&
    STRAVA_ASPECT_TYPES.has(payload.aspect_type)
  );
}

// Register Better Auth routes.
// Note: no CORS option needed — all browser requests go through the Next.js proxy
// (apps/web/app/api/auth/[...all]/route.ts), so Convex never receives direct
// cross-origin requests from browsers.
authComponent.registerRoutes(http, createAuth);

/**
 * Stripe webhook endpoint
 *
 * This endpoint receives webhook events from Stripe and processes payment confirmations.
 * Each challenge can have its own Stripe account, so we need to:
 * 1. Parse the event to get the challenge ID from metadata, or for refunds of
 *    older payments, from the payment we saved
 * 2. Look up the challenge's webhook secret
 * 3. Verify the signature
 * 4. Process the event
 */
http.route({
  path: "/stripe/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await request.text();
    const signature = request.headers.get("stripe-signature");

    if (!signature) {
      return new Response("Missing stripe-signature header", { status: 400 });
    }

    // Each challenge can use its own Stripe account, so read the challenge from
    // the unverified body only to find which secret must have signed it.
    let claimed: Partial<Stripe.Checkout.Session | Stripe.Charge>;
    let testEvent: boolean;
    let isRefund: boolean;
    try {
      const unverified = JSON.parse(body) as Stripe.Event;
      isRefund = unverified.type === "charge.refunded";
      if (!isRefund && !unverified.type.startsWith("checkout.session.")) {
        return new Response("OK - not a payment event", { status: 200 });
      }
      claimed = unverified.data.object as Stripe.Checkout.Session | Stripe.Charge;
      testEvent = unverified.livemode === false;
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    let claimedChallengeId = claimed.metadata?.challengeId;
    if (isRefund && !claimedChallengeId && typeof claimed.payment_intent === "string") {
      claimedChallengeId =
        (await ctx.runQuery(internal.queries.paymentConfigInternal.getChallengeIdForPayment, {
          stripePaymentIntentId: claimed.payment_intent,
        })) ?? undefined;
    }
    if (!claimedChallengeId) {
      return new Response("OK - not a challenge payment", { status: 200 });
    }

    const config = await ctx.runQuery(internal.queries.paymentConfigInternal.getConfigForWebhook, {
      challengeId: claimedChallengeId as Id<"challenges">,
    });
    if (!config) {
      console.error("Payment config not found for challenge:", claimedChallengeId);
      return new Response("Payment config not found", { status: 400 });
    }
    if (testEvent && !config.testMode) {
      return new Response("OK - test event ignored in live mode", { status: 200 });
    }

    const encryptedWebhookSecret = testEvent
      ? config.stripeTestWebhookSecret
      : config.stripeWebhookSecret;
    if (!encryptedWebhookSecret) {
      console.error("Webhook secret not configured for challenge:", claimedChallengeId);
      return new Response("Webhook secret not configured", { status: 400 });
    }

    let event: Stripe.Event;
    try {
      event = await verifyWebhookSignature(body, signature, decryptKey(encryptedWebhookSecret));
    } catch (err) {
      console.error("Webhook signature verification failed:", err);
      return new Response("Webhook signature verification failed", { status: 400 });
    }

    try {
      if (event.type === "charge.refunded") {
        const charge = event.data.object;
        const result = await ctx.runMutation(internal.mutations.payments.handleRefund, {
          // The secret that signed this event belongs to this challenge
          challengeId: claimedChallengeId as Id<"challenges">,
          stripePaymentIntentId: charge.payment_intent as string,
          amountInCents: charge.amount,
          refundedAmountInCents: charge.amount_refunded,
        });
        if (!result.success) {
          // The refund can arrive before the payment. An error makes Stripe retry.
          console.error("No payment to refund for challenge:", claimedChallengeId);
          return new Response("Payment not found", { status: 500 });
        }
        return new Response("OK", { status: 200 });
      }

      const checkout = event.data.object as Stripe.Checkout.Session;
      const challengeId = checkout.metadata!.challengeId as Id<"challenges">;

      switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded": {
          if (checkout.payment_status !== "paid") break;
          const result = await ctx.runMutation(internal.mutations.payments.handlePaymentSuccess, {
            stripeCheckoutSessionId: checkout.id,
            stripePaymentIntentId: (checkout.payment_intent as string | null) ?? undefined,
            stripeCustomerId: (checkout.customer as string | null) ?? undefined,
            stripeCustomerEmail: checkout.customer_email ?? undefined,
            amountInCents: checkout.amount_total ?? undefined, // Actual amount paid (captures donation overpay)
            // Lets the mutation recover if checkout stopped before saving its records
            challengeId,
            userId: checkout.metadata!.userId as Id<"users"> | undefined,
          });
          if (!result.success) {
            console.error("handlePaymentSuccess failed:", result.error);
            return new Response("Payment processing failed", { status: 500 });
          }
          break;
        }

        case "checkout.session.expired":
        case "checkout.session.async_payment_failed": {
          const expired = event.type === "checkout.session.expired";
          await ctx.runMutation(internal.mutations.payments.handlePaymentFailure, {
            stripeCheckoutSessionId: checkout.id,
            challengeId,
            expired,
            failureReason: expired ? "Session expired" : "Payment failed",
          });
          break;
        }
      }

      return new Response("OK", { status: 200 });
    } catch (err) {
      console.error("Error processing webhook:", err);
      return new Response("Webhook processing error", { status: 500 });
    }
  }),
});

/**
 * Strava webhook verification endpoint (GET)
 * Called by Strava when setting up webhook subscription
 */
http.route({
  path: "/strava/webhook",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    if (mode === "subscribe" && token === process.env.STRAVA_VERIFY_TOKEN) {
      console.log("Strava webhook subscription verified");
      return new Response(JSON.stringify({ "hub.challenge": challenge }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Invalid verification token" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

/**
 * Strava webhook event handler (POST)
 * Stores raw payload and delegates processing to internalAction
 */
http.route({
  path: "/strava/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    let payloadId: string | null = null;

    try {
      const body = await request.json();
      if (!isStravaWebhookPayload(body)) {
        throw new Error("Invalid Strava webhook payload");
      }
      const eventType = `${body.object_type}.${body.aspect_type}`;

      // Store raw webhook payload immediately
      payloadId = await ctx.runMutation(
        internal.mutations.webhookPayloads.store,
        {
          service: "strava" as const,
          eventType,
          payload: body,
        }
      );

      // Schedule processing asynchronously so we can return 200 to Strava
      // immediately. Strava expects a response within ~2s or it disconnects.
      // The payload is already persisted above, so nothing is lost if the
      // scheduled action fails — it can be reprocessed from webhookPayloads.
      await ctx.scheduler.runAfter(
        0,
        internal.actions.strava.processStravaWebhook,
        {
          payloadId,
          event: body,
        }
      );
    } catch (error) {
      console.error("Strava Webhook Error:", error);

      // Mark payload as failed if we managed to store it
      if (payloadId) {
        try {
          await ctx.runMutation(internal.mutations.webhookPayloads.updateStatus, {
            payloadId: payloadId as any,
            status: "failed" as const,
            error: error instanceof Error ? error.message : String(error),
          });
        } catch (updateError) {
          console.error("Failed to update webhook payload status:", updateError);
        }
      }
    }

    // Always return 200 to Strava to prevent retries (payload stored for reprocessing)
    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

/** Mail written to the support address, passed on to whoever answers it. */
http.route({
  path: "/support/inbox",
  method: "POST",
  handler: httpAction(async (_ctx, request) => {
    const secret = process.env.SUPPORT_WEBHOOK_SECRET;
    const forwardTo = process.env.SUPPORT_FORWARD_TO;
    const apiKey = process.env.RESEND_API_KEY;
    // A failed answer makes the provider try again, so mail isn't lost.
    if (!secret || !forwardTo || !apiKey) return new Response("Not set up", { status: 503 });

    const body = await request.text();
    if (!(await isSignedWebhook(request.headers, body, secret))) {
      return new Response("Invalid signature", { status: 401 });
    }
    try {
      const emailId = supportEmailId(JSON.parse(body));
      if (emailId) await forwardSupportEmail(emailId, forwardTo, apiKey);
      return new Response("OK", { status: 200 });
    } catch (error) {
      console.error("Support email wasn't passed on:", error);
      return new Response("Try again", { status: 500 });
    }
  }),
});

// ─── REST API v1 ─────────────────────────────────────────────────────────────
// All /api/v1/* routes are handled by the API router.
// Register each HTTP method with pathPrefix to catch all API routes.
const API_V1_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;
for (const method of API_V1_METHODS) {
  http.route({
    pathPrefix: "/api/v1/",
    method,
    handler: apiV1Router,
  });
}

export default http;
