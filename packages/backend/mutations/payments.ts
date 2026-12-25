import { mutation, internalMutation, type MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { requireCurrentUser } from "../lib/ids";

/**
 * Schedule on_signup emails if any enabled sequences exist for the challenge.
 * Used after payment is confirmed to send welcome emails.
 */
async function scheduleSignupEmails(
  ctx: { db: any; scheduler: any },
  challengeId: Id<"challenges">,
  userId: Id<"users">,
) {
  const signupSequences = await ctx.db
    .query("emailSequences")
    .withIndex("challengeTrigger", (q: any) =>
      q.eq("challengeId", challengeId).eq("trigger", "on_signup")
    )
    .collect();

  const hasEnabled = signupSequences.some((seq: any) => seq.enabled);
  if (hasEnabled) {
    await ctx.scheduler.runAfter(
      0,
      internal.mutations.emailSequences.triggerOnSignup,
      { challengeId, userId },
    );
  }
}

async function creditInviteAttributionOnPayment(
  ctx: { db: any },
  participation: {
    invitedByUserId?: Id<"users">;
    challengeId: Id<"challenges">;
    userId: Id<"users">;
  },
  now: number,
) {
  if (!participation.invitedByUserId || participation.invitedByUserId === participation.userId) {
    return;
  }

  const inviterParticipation = await ctx.db
    .query("userChallenges")
    .withIndex("userChallengeUnique", (q: any) =>
      q.eq("userId", participation.invitedByUserId).eq("challengeId", participation.challengeId)
    )
    .first();

  if (inviterParticipation) {
    await ctx.db.patch(inviterParticipation._id, {
      inviteCount: (inviterParticipation.inviteCount ?? 0) + 1,
      updatedAt: now,
    });
  }

  const challenge = await ctx.db.get(participation.challengeId);
  await ctx.db.insert("notifications", {
    userId: participation.invitedByUserId,
    actorId: participation.userId,
    type: "invite_accepted",
    data: {
      challengeId: participation.challengeId,
      challengeName: challenge?.name ?? "Challenge",
    },
    createdAt: now,
  });
}

/**
 * Clear a user's test payment data so they can re-test the payment flow.
 * Only works when the challenge payment config is in test mode.
 * Requires challenge admin permissions.
 */
export const clearTestPayment = mutation({
  args: {
    challengeId: v.id("challenges"),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    // Auth: require challenge admin
    const currentUser = await requireCurrentUser(ctx);

    const challenge = await ctx.db.get(args.challengeId);
    if (!challenge) {
      throw new Error("Challenge not found");
    }

    const isGlobalAdmin = currentUser.role === "admin";
    const isCreator = challenge.creatorId === currentUser._id;
    const adminParticipation = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q) =>
        q.eq("userId", currentUser._id).eq("challengeId", args.challengeId)
      )
      .first();
    const isChallengeAdmin = adminParticipation?.role === "admin";

    if (!isGlobalAdmin && !isCreator && !isChallengeAdmin) {
      throw new Error("Not authorized - challenge admin required");
    }

    // Verify test mode is enabled
    const paymentConfig = await ctx.db
      .query("challengePaymentConfig")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .first();

    if (!paymentConfig || !paymentConfig.testMode) {
      throw new Error("Can only clear payments when test mode is enabled");
    }

    const now = Date.now();

    // Reset payment status on the user's participation
    const participation = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q) =>
        q.eq("userId", args.userId).eq("challengeId", args.challengeId)
      )
      .first();

    if (participation) {
      await ctx.db.patch(participation._id, {
        paymentStatus: "unpaid",
        paymentReceivedAt: undefined,
        paymentReference: undefined,
        updatedAt: now,
      });
    }

    // Delete all payment records for this user + challenge
    const paymentRecords = await ctx.db
      .query("paymentRecords")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();

    const userPaymentRecords = paymentRecords.filter(
      (r) => r.userId === args.userId
    );

    for (const record of userPaymentRecords) {
      await ctx.db.delete(record._id);
    }

    return { success: true, deletedRecords: userPaymentRecords.length };
  },
});

/**
 * Internal mutation: reset a user's payment status to "unpaid".
 * Used for admin testing of the payment flow.
 */
export const resetPaymentStatus = internalMutation({
  args: {
    userId: v.id("users"),
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    const participation = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q) =>
        q.eq("userId", args.userId).eq("challengeId", args.challengeId)
      )
      .first();

    if (!participation) {
      throw new Error("Participation not found");
    }

    await ctx.db.patch(participation._id, {
      paymentStatus: "unpaid",
      paymentReceivedAt: undefined,
      paymentReference: undefined,
      updatedAt: Date.now(),
    });

    return { success: true };
  },
});

/**
 * Internal mutation: prepare a checkout by validating state and creating DB records.
 * Called by the createCheckoutSession action after it creates the Stripe session.
 */
export const prepareCheckout = internalMutation({
  args: {
    userId: v.id("users"),
    challengeId: v.id("challenges"),
    stripeCheckoutSessionId: v.string(),
    amountInCents: v.number(),
    currency: v.string(),
    invitedByUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const invitedByUserId =
      args.invitedByUserId && args.invitedByUserId !== args.userId
        ? args.invitedByUserId
        : undefined;

    // Check existing participation
    const existingParticipation = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q) =>
        q.eq("userId", args.userId).eq("challengeId", args.challengeId)
      )
      .first();

    // Create a pending payment record
    await ctx.db.insert("paymentRecords", {
      challengeId: args.challengeId,
      userId: args.userId,
      userChallengeId: existingParticipation?._id,
      stripeCheckoutSessionId: args.stripeCheckoutSessionId,
      amountInCents: args.amountInCents,
      currency: args.currency,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });

    // If user doesn't have a participation yet, create one with pending payment
    if (!existingParticipation) {
      await ctx.db.insert("userChallenges", {
        userId: args.userId,
        challengeId: args.challengeId,
        invitedByUserId,
        joinedAt: now,
        totalPoints: 0,
        currentStreak: 0,
        modifierFactor: 1,
        paymentStatus: "pending",
        paymentReference: args.stripeCheckoutSessionId,
        updatedAt: now,
      });
    } else if (existingParticipation.paymentStatus !== "paid") {
      // Update existing participation to pending
      await ctx.db.patch(existingParticipation._id, {
        ...(invitedByUserId && !existingParticipation.invitedByUserId
          ? { invitedByUserId }
          : {}),
        paymentStatus: "pending",
        paymentReference: args.stripeCheckoutSessionId,
        updatedAt: now,
      });
    }
  },
});

type StripePaymentDetails = {
  stripePaymentIntentId?: string;
  stripeCustomerId?: string;
  stripeCustomerEmail?: string;
  amountInCents?: number; // Actual amount paid (may exceed the minimum in donation mode)
};

/**
 * Record a confirmed payment and make its owner a paid member. The webhook and
 * the confirmation page can both report the same payment, in either order.
 */
async function settlePayment(
  ctx: MutationCtx,
  paymentRecord: Doc<"paymentRecords">,
  { amountInCents, ...stripe }: StripePaymentDetails,
) {
  const now = Date.now();
  const { challengeId, userId } = paymentRecord;
  const participation = await ctx.db
    .query("userChallenges")
    .withIndex("userChallengeUnique", (q) =>
      q.eq("userId", userId).eq("challengeId", challengeId),
    )
    .first();

  const alreadyCompleted = paymentRecord.status === "completed";
  if (alreadyCompleted && participation) return { success: true, alreadyCompleted };

  const paid = {
    paymentStatus: "paid" as const,
    paymentReceivedAt: now,
    paymentReference: stripe.stripePaymentIntentId || paymentRecord.stripeCheckoutSessionId,
    updatedAt: now,
  };
  let participationId = participation?._id;
  if (participation) {
    // Someone who left and then paid again is rejoining.
    await ctx.db.patch(participation._id, { ...paid, leftAt: undefined });
    if (participation.paymentStatus !== "paid") {
      await creditInviteAttributionOnPayment(ctx, participation, now);
    }
  } else {
    console.warn("Creating missing participation for session:", paymentRecord.stripeCheckoutSessionId);
    participationId = await ctx.db.insert("userChallenges", {
      userId,
      challengeId,
      joinedAt: now,
      totalPoints: 0,
      currentStreak: 0,
      modifierFactor: 1,
      ...paid,
    });
  }

  if (!alreadyCompleted) {
    await ctx.db.patch(paymentRecord._id, {
      ...stripe,
      ...(amountInCents !== undefined && { amountInCents }),
      status: "completed",
      failureReason: undefined,
      completedAt: now,
      updatedAt: now,
    });
  }
  if (!paymentRecord.userChallengeId) {
    await ctx.db.patch(paymentRecord._id, { userChallengeId: participationId });
  }

  await scheduleSignupEmails(ctx, challengeId, userId);
  return { success: true, ...(alreadyCompleted && { alreadyCompleted }) };
}

const stripePaymentDetails = {
  stripePaymentIntentId: v.optional(v.string()),
  stripeCustomerId: v.optional(v.string()),
  stripeCustomerEmail: v.optional(v.string()),
  amountInCents: v.optional(v.number()),
};

function findPaymentRecord(ctx: MutationCtx, sessionId: string) {
  return ctx.db
    .query("paymentRecords")
    .withIndex("stripeCheckoutSessionId", (q) => q.eq("stripeCheckoutSessionId", sessionId))
    .first();
}

type SettleResult = { success: boolean; alreadyCompleted?: boolean; error?: string };

/**
 * Internal mutation to handle successful payment (called by webhook)
 */
export const handlePaymentSuccess = internalMutation({
  args: {
    stripeCheckoutSessionId: v.string(),
    ...stripePaymentDetails,
    // Metadata from Stripe session — used to self-heal if prepareCheckout never ran
    challengeId: v.optional(v.id("challenges")),
    userId: v.optional(v.id("users")),
  },
  handler: async (
    ctx,
    { stripeCheckoutSessionId, challengeId, userId, ...details },
  ): Promise<SettleResult> => {
    let paymentRecord = await findPaymentRecord(ctx, stripeCheckoutSessionId);

    if (paymentRecord && challengeId && paymentRecord.challengeId !== challengeId) {
      return { success: false, error: "Payment belongs to another challenge" };
    }

    // Self-heal: if no payment record exists but we have metadata, create one
    if (!paymentRecord) {
      if (!challengeId || !userId) {
        return { success: false, error: "Payment record not found" };
      }
      console.warn("Creating missing payment record for session:", stripeCheckoutSessionId);
      const now = Date.now();
      const id = await ctx.db.insert("paymentRecords", {
        challengeId,
        userId,
        stripeCheckoutSessionId,
        amountInCents: details.amountInCents ?? 0,
        currency: "usd",
        status: "pending",
        createdAt: now,
        updatedAt: now,
      });
      paymentRecord = (await ctx.db.get(id))!;
    }

    return settlePayment(ctx, paymentRecord, details);
  },
});

/**
 * Internal mutation to handle a failed or expired checkout (called by webhook)
 */
export const handlePaymentFailure = internalMutation({
  args: {
    stripeCheckoutSessionId: v.string(),
    challengeId: v.optional(v.id("challenges")),
    expired: v.optional(v.boolean()),
    failureReason: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<SettleResult> => {
    const paymentRecord = await findPaymentRecord(ctx, args.stripeCheckoutSessionId);
    if (
      !paymentRecord ||
      (args.challengeId && paymentRecord.challengeId !== args.challengeId)
    ) {
      console.error("Payment record not found for session:", args.stripeCheckoutSessionId);
      return { success: false, error: "Payment record not found" };
    }
    if (paymentRecord.status === "completed") return { success: true, alreadyCompleted: true };

    const now = Date.now();
    await ctx.db.patch(paymentRecord._id, {
      status: "failed",
      failureReason: args.failureReason,
      updatedAt: now,
    });

    // An old checkout can expire after the member paid or started a new one.
    const participation = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q) =>
        q.eq("userId", paymentRecord.userId).eq("challengeId", paymentRecord.challengeId),
      )
      .first();
    if (
      participation?.paymentStatus === "pending" &&
      participation.paymentReference === args.stripeCheckoutSessionId
    ) {
      await ctx.db.patch(participation._id, {
        paymentStatus: args.expired ? "unpaid" : "failed",
        updatedAt: now,
      });
    }

    return { success: true };
  },
});

/**
 * Internal mutation to record a refund (called by webhook). Only the payment
 * changes: the member stays, and admins decide whether to remove them.
 */
export const handleRefund = internalMutation({
  args: {
    challengeId: v.id("challenges"),
    stripePaymentIntentId: v.string(),
    amountInCents: v.number(),
    refundedAmountInCents: v.number(), // Total refunded so far, not just this refund
  },
  handler: async (ctx, args): Promise<{ success: boolean }> => {
    const payments = await ctx.db
      .query("paymentRecords")
      .withIndex("stripePaymentIntentId", (q) =>
        q.eq("stripePaymentIntentId", args.stripePaymentIntentId),
      )
      .collect();
    const payment = payments.find((p) => p.challengeId === args.challengeId);
    if (!payment) return { success: false };

    // Events can repeat or arrive out of order, so an older total never wins.
    if (args.refundedAmountInCents > (payment.refundedAmountInCents ?? 0)) {
      await ctx.db.patch(payment._id, {
        // Older payments were saved at the minimum price, not the amount paid.
        amountInCents: args.amountInCents,
        refundedAmountInCents: args.refundedAmountInCents,
        updatedAt: Date.now(),
      });
    }
    return { success: true };
  },
});

/**
 * Internal mutation: mark a checkout session as verified/completed.
 * Called by the verifyCheckoutSession action.
 */
export const completeVerification = internalMutation({
  args: { sessionId: v.string(), ...stripePaymentDetails },
  handler: async (ctx, { sessionId, ...details }): Promise<SettleResult> => {
    const paymentRecord = await findPaymentRecord(ctx, sessionId);
    if (!paymentRecord) throw new Error("Payment record not found");
    return settlePayment(ctx, paymentRecord, details);
  },
});
