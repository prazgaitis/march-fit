import { mutation } from "../_generated/server";
import { v } from "convex/values";
import { requireCurrentUser } from "../lib/ids";

/**
 * Mark all unread notifications as read for a user.
 */
export const markAllAsRead = mutation({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    if (user._id !== args.userId) throw new Error("Not authorized");

    const unread = await ctx.db
      .query("notifications")
      .withIndex("userReadAt", (q) =>
        q.eq("userId", args.userId).eq("readAt", undefined),
      )
      .collect();
    const now = Date.now();

    await Promise.all(
      unread.map((n) => ctx.db.patch(n._id, { readAt: now }))
    );

    return { marked: unread.length };
  },
});
