import { query } from "../_generated/server";
import { getCurrentUser } from "../lib/ids";

/** People the signed-in member has blocked, newest first. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const me = await getCurrentUser(ctx);
    if (!me) return [];
    const rows = await ctx.db
      .query("blocks")
      .withIndex("blockerBlocked", (q) => q.eq("blockerId", me._id))
      .collect();
    rows.sort((a, b) => b.createdAt - a.createdAt);
    const people = await Promise.all(rows.map((row) => ctx.db.get(row.blockedId)));
    return people.flatMap((user) =>
      user
        ? [{ id: user._id, username: user.username, name: user.name, avatarUrl: user.avatarUrl }]
        : [],
    );
  },
});
