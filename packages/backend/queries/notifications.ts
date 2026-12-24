import { query, type QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { v } from "convex/values";
import { hiddenUserIds } from "../lib/blocks";
import { getCurrentUser } from "../lib/ids";
import { isAdminNotice } from "../lib/notifications";

/**
 * Many notifications store only a workout, a comment or nothing at all. Fill in
 * the workout and challenge so a client never has to guess where a link goes.
 */
async function withLinkTarget(
  ctx: QueryCtx,
  notification: Doc<"notifications">,
) {
  const data: Record<string, unknown> = { ...notification.data };
  if (data.challengeId) return data;

  if (!data.activityId && typeof data.commentId === "string") {
    const id = ctx.db.normalizeId("comments", data.commentId);
    const comment = id && (await ctx.db.get(id));
    if (comment?.activityId) data.activityId = comment.activityId;
  }
  if (typeof data.activityId === "string") {
    const id = ctx.db.normalizeId("activities", data.activityId);
    const activity = id && (await ctx.db.get(id));
    if (activity) data.challengeId = activity.challengeId;
    return data;
  }

  const shared = await latestSharedChallenge(
    ctx,
    notification.userId,
    notification.actorId,
  );
  if (shared) data.challengeId = shared;
  return data;
}

/** The challenge both people joined most recently, for profile links. */
async function latestSharedChallenge(
  ctx: QueryCtx,
  userId: Id<"users">,
  actorId: Id<"users">,
) {
  const [mine, theirs] = await Promise.all(
    [userId, actorId].map((id) =>
      ctx.db
        .query("userChallenges")
        .withIndex("userId", (q) => q.eq("userId", id))
        .collect(),
    ),
  );
  const joined = new Set(
    theirs.filter((row) => !row.leftAt).map((row) => row.challengeId),
  );
  return mine
    .filter((row) => !row.leftAt && joined.has(row.challengeId))
    .sort((a, b) => b._creationTime - a._creationTime)[0]?.challengeId;
}

/**
 * Get notifications for a user
 */
export const getByUser = query({
  args: {
    userId: v.id("users"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (viewer?._id !== args.userId) return [];
    const hidden = await hiddenUserIds(ctx, viewer);
    const limit = args.limit ?? 50;

    const notifications = await ctx.db
      .query("notifications")
      .withIndex("userId", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(limit)
      .then((rows) =>
        rows.filter((n) => isAdminNotice(n.type) || !hidden.has(n.actorId)),
      );

    // Get actor data for each notification
    const result = await Promise.all(
      notifications.map(async (notification) => {
        const actor = await ctx.db.get(notification.actorId);
        return {
          id: notification._id,
          type: notification.type,
          data: await withLinkTarget(ctx, notification),
          readAt: notification.readAt,
          createdAt: notification.createdAt,
          actor: actor
            ? {
                id: actor._id,
                name: actor.name,
                username: actor.username,
                avatarUrl: actor.avatarUrl,
              }
            : null,
        };
      })
    );

    return result.filter((n) => n.actor !== null);
  },
});

/**
 * Get unread notification count for a user
 */
export const getUnreadCount = query({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const viewer = await getCurrentUser(ctx);
    if (viewer?._id !== args.userId) return 0;
    const hidden = await hiddenUserIds(ctx, viewer);
    const unread = await ctx.db
      .query("notifications")
      .withIndex("userReadAt", (q) =>
        q.eq("userId", args.userId).eq("readAt", undefined),
      )
      .collect();

    return unread.filter((n) => isAdminNotice(n.type) || !hidden.has(n.actorId)).length;
  },
});
