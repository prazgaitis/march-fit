import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation } from "../_generated/server";
import { canUserViewChallenge } from "../lib/challengeAccess";
import { notifyFeedbackAdmins } from "../lib/feedbackNotifications";
import { requireCurrentUser } from "../lib/ids";
import { plainText } from "../lib/mentions";

const QUOTE_LENGTH = 500;

/**
 * Report a comment, a forum post or a person to the challenge admins. Reports
 * are kept with feedback, so admins can answer them and mark them as fixed.
 */
export const create = mutation({
  args: {
    challengeId: v.id("challenges"),
    target: v.union(v.literal("comment"), v.literal("forum_post"), v.literal("person")),
    targetId: v.string(),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireCurrentUser(ctx);
    const reason = args.reason.trim();
    if (!reason) throw new ConvexError("Say what's wrong.");
    if (!(await canUserViewChallenge(ctx, me, args.challengeId))) {
      throw new ConvexError("You're not in this challenge.");
    }

    let reportedUserId: Id<"users"> | null = null;
    let quote = "";
    if (args.target === "comment") {
      const id = ctx.db.normalizeId("comments", args.targetId);
      const comment = id && (await ctx.db.get(id));
      const activity = comment?.activityId && (await ctx.db.get(comment.activityId));
      if (comment && !comment.deletedAt && activity && activity.challengeId === args.challengeId) {
        reportedUserId = comment.userId;
        quote = plainText(comment.content);
      }
    } else if (args.target === "forum_post") {
      const id = ctx.db.normalizeId("forumPosts", args.targetId);
      const post = id && (await ctx.db.get(id));
      if (post && !post.deletedAt && post.challengeId === args.challengeId) {
        reportedUserId = post.userId;
        quote = [post.title, plainText(post.content)].filter(Boolean).join("\n");
      }
    } else {
      const id = ctx.db.normalizeId("users", args.targetId);
      const membership =
        id &&
        (await ctx.db
          .query("userChallenges")
          .withIndex("userChallengeUnique", (q) =>
            q.eq("userId", id).eq("challengeId", args.challengeId),
          )
          .first());
      if (membership) reportedUserId = id;
    }
    const reported = reportedUserId && (await ctx.db.get(reportedUserId));
    if (!reported) throw new ConvexError("That's no longer there.");
    if (reported._id === me._id) throw new ConvexError("You can't report yourself.");

    const what = { comment: "Comment", forum_post: "Forum post", person: "Member" }[args.target];
    const now = Date.now();
    const feedbackId = await ctx.db.insert("feedback", {
      challengeId: args.challengeId,
      userId: me._id,
      type: "report",
      title: `${what} reported: @${reported.username}`,
      description: quote ? `${reason}\n\nThey wrote:\n${quote.slice(0, QUOTE_LENGTH)}` : reason,
      reportedUserId: reported._id,
      status: "open",
      createdAt: now,
      updatedAt: now,
    });
    await notifyFeedbackAdmins(ctx, feedbackId, "feedback_new");
    return { reported: true };
  },
});
