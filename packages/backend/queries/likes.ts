import { query } from "../_generated/server";
import { v } from "convex/values";
import { hiddenUserIds } from "../lib/blocks";
import { canViewActivity } from "../lib/challengeAccess";
import { getCurrentUser } from "../lib/ids";

/**
 * Get all users who liked an activity, ordered by most recent first.
 */
export const getLikers = query({
  args: {
    activityId: v.id("activities"),
  },
  handler: async (ctx, args) => {
    if (!(await canViewActivity(ctx, args.activityId))) return [];

    const challengeId = (await ctx.db.get(args.activityId))?.challengeId;
    const hidden = await hiddenUserIds(ctx, await getCurrentUser(ctx), challengeId);
    const rows = await ctx.db
      .query("likes")
      .withIndex("activityId", (q) => q.eq("activityId", args.activityId))
      .collect();

    const likes = rows.filter((like) => !hidden.has(like.userId));

    // Sort newest first
    likes.sort((a, b) => b.createdAt - a.createdAt);

    const likers = await Promise.all(
      likes.map(async (like) => {
        const user = await ctx.db.get(like.userId);
        if (!user) return null;
        return {
          id: user._id,
          name: user.name ?? null,
          username: user.username,
          avatarUrl: user.avatarUrl ?? null,
        };
      }),
    );

    return likers.filter((u) => u !== null);
  },
});
