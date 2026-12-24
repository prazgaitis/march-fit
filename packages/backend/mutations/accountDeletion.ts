import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, mutation, type MutationCtx } from "../_generated/server";
import {
  avatarMediaId,
  handOverChallenges,
  leaveEveryChallenge,
  removeContentBatch,
} from "../lib/accountDeletion";
import { requireCurrentUser } from "../lib/ids";

/**
 * Delete the signed-in member's account. Sign-in, profile details and rankings
 * go at once. Their workouts and posts follow in the background.
 */
export const deleteMyAccount = mutation({
  args: { confirm: v.literal("delete") },
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Please sign in again.");
    await deleteAccount(ctx, user, identity.subject);
    return { deleted: true };
  },
});

/** For people who write to support. Both details must match the same account. */
export const deleteForMember = internalMutation({
  args: { userId: v.id("users"), email: v.string() },
  handler: async (ctx, { userId, email }) => {
    const user = await ctx.db.get(userId);
    if (!user || user.deletedAt || user.email !== email) throw new Error("No such account");
    await deleteAccount(ctx, user);
    return { deleted: true };
  },
});

async function deleteAccount(ctx: MutationCtx, user: Doc<"users">, authId?: string) {
  const now = Date.now();

  const signIn = await removeSignIn(ctx, user.email);
  await handOverChallenges(ctx, user._id);
  const challengeIds = await leaveEveryChallenge(ctx, user._id);

  for (const key of await ctx.db
    .query("apiKeys")
    .withIndex("userId", (q) => q.eq("userId", user._id))
    .collect()) {
    await ctx.db.delete(key._id);
  }
  for (const integration of await ctx.db
    .query("userIntegrations")
    .withIndex("userId", (q) => q.eq("userId", user._id))
    .collect()) {
    if (integration.service === "strava" && !integration.revoked && integration.accessToken) {
      await ctx.scheduler.runAfter(0, internal.actions.accountDeletion.disconnectStrava, {
        accessToken: integration.accessToken,
        refreshToken: integration.refreshToken,
        expiresAt: integration.expiresAt,
      });
    }
    await ctx.db.delete(integration._id);
  }
  // Payments stay for the accounts, without the address.
  for (const payment of await ctx.db
    .query("paymentRecords")
    .withIndex("userId", (q) => q.eq("userId", user._id))
    .collect()) {
    if (payment.stripeCustomerEmail) {
      await ctx.db.patch(payment._id, { stripeCustomerEmail: undefined });
    }
  }

  const photo = avatarMediaId(user.avatarUrl);
  if (photo) await scheduleMediaRemoval(ctx, [photo]);

  await ctx.db.replace(user._id, {
    username: `deleted_${user._id.slice(-6)}`,
    email: `${user._id}@deleted.invalid`,
    name: "Deleted member",
    role: "user",
    deletedAt: now,
    deletedAuthId: authId ?? signIn ?? undefined,
    createdAt: user.createdAt,
    updatedAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.mutations.accountDeletion.removeContent, {
    userId: user._id,
    challengeIds,
  });
}

/** Works through everything the member posted, a batch at a time. */
export const removeContent = internalMutation({
  args: { userId: v.id("users"), challengeIds: v.array(v.id("challenges")) },
  handler: async (ctx, args) => {
    // Never run against an account that's still in use.
    if (!(await ctx.db.get(args.userId))?.deletedAt) throw new Error("Account isn't deleted");
    const { media, done, challengeIds } = await removeContentBatch(
      ctx,
      args.userId,
      args.challengeIds,
    );
    if (media.length) await scheduleMediaRemoval(ctx, media);
    if (!done) {
      await ctx.scheduler.runAfter(0, internal.mutations.accountDeletion.removeContent, {
        userId: args.userId,
        challengeIds,
      });
    }
  },
});

/** Every way in: sessions, passwords, linked accounts and pending email links. */
async function removeSignIn(ctx: MutationCtx, email: string) {
  const auth = components.betterAuth.adapter;
  const account = await ctx.runQuery(auth.findOne, {
    model: "user",
    where: [{ field: "email", value: email }],
  });
  if (!account) return null;
  const paginationOpts = { numItems: 200, cursor: null };
  const where = [{ field: "userId" as const, value: account._id }];
  await ctx.runMutation(auth.deleteMany, { input: { model: "session", where }, paginationOpts });
  await ctx.runMutation(auth.deleteMany, { input: { model: "account", where }, paginationOpts });
  await ctx.runMutation(auth.deleteMany, {
    input: { model: "verification", where: [{ field: "value", value: account._id }] },
    paginationOpts,
  });
  await ctx.runMutation(auth.deleteOne, {
    input: { model: "user", where: [{ field: "_id", value: account._id }] },
  });
  return account._id as string;
}

function scheduleMediaRemoval(ctx: MutationCtx, media: string[]) {
  return ctx.scheduler.runAfter(0, internal.actions.accountDeletion.removeMedia, { media });
}
