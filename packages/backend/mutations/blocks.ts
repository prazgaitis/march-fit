import { ConvexError, v } from "convex/values";
import { mutation } from "../_generated/server";
import { findBlock } from "../lib/blocks";
import { requireCurrentUser } from "../lib/ids";

/** Stop seeing each other's posts and comments. Neither person is told. */
export const block = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const me = await requireCurrentUser(ctx);
    if (me._id === userId) throw new ConvexError("You can't block yourself.");
    if (!(await ctx.db.get(userId))) throw new ConvexError("Member not found.");
    if (!(await findBlock(ctx, me._id, userId))) {
      await ctx.db.insert("blocks", {
        blockerId: me._id,
        blockedId: userId,
        createdAt: Date.now(),
      });
    }
    for (const [followerId, followingId] of [[me._id, userId], [userId, me._id]] as const) {
      const follow = await ctx.db
        .query("follows")
        .withIndex("followerFollowing", (q) =>
          q.eq("followerId", followerId).eq("followingId", followingId),
        )
        .first();
      if (follow) await ctx.db.delete(follow._id);
    }
    return { blocked: true };
  },
});

export const unblock = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const me = await requireCurrentUser(ctx);
    const row = await findBlock(ctx, me._id, userId);
    if (row) await ctx.db.delete(row._id);
    return { blocked: false };
  },
});
