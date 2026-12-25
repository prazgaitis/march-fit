import { internalQuery, query } from "../_generated/server";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { isChallengeAdmin, requireChallengeAdmin } from "../lib/challengeAdmin";
import { requireCurrentUser } from "../lib/ids";

async function buildFeedbackRows(
  ctx: QueryCtx,
  challengeId: Id<"challenges">,
  viewerId: Id<"users">,
  reporterUserId?: Id<"users">
) {
  const feedback = await ctx.db
    .query("feedback")
    .withIndex("challengeId", (q) => q.eq("challengeId", challengeId))
    .collect();

  return Promise.all(
    feedback
      .filter((entry) => entry.reportedUserId !== viewerId)
      .filter((entry) => (reporterUserId ? entry.userId === reporterUserId : true))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(async (entry) => {
        const [reporter, fixedBy, respondedBy] = await Promise.all([
          ctx.db.get(entry.userId),
          entry.fixedById ? ctx.db.get(entry.fixedById) : null,
          entry.respondedById ? ctx.db.get(entry.respondedById) : null,
        ]);

        return {
          ...entry,
          id: entry._id,
          reporter: reporter
            ? {
                id: reporter._id,
                name: reporter.name ?? null,
                username: reporter.username ?? "unknown",
                avatarUrl: reporter.avatarUrl ?? null,
              }
            : null,
          fixedBy: fixedBy
            ? {
                id: fixedBy._id,
                name: fixedBy.name ?? null,
                username: fixedBy.username ?? "unknown",
              }
            : null,
          respondedBy: respondedBy
            ? {
                id: respondedBy._id,
                name: respondedBy.name ?? null,
                username: respondedBy.username ?? "unknown",
              }
            : null,
        };
      })
  );
}

export const listByChallenge = query({
  args: {
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);

    const challenge = await ctx.db.get(args.challengeId);
    if (!challenge) {
      throw new Error("Challenge not found");
    }

    const isAdmin = await isChallengeAdmin(ctx, user, args.challengeId);
    const participation = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q) =>
        q.eq("userId", user._id).eq("challengeId", args.challengeId)
      )
      .first();

    if (!participation && !isAdmin) {
      throw new Error("Must be a challenge participant");
    }

    const rows = await buildFeedbackRows(ctx, args.challengeId, user._id, user._id);

    return {
      items: rows,
      canMarkFixed: isAdmin,
    };
  },
});

export const listForAdmin = query({
  args: {
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);

    await requireChallengeAdmin(ctx, args.challengeId);
    return { items: await buildFeedbackRows(ctx, args.challengeId, user._id) };
  },
});

export const listByChallengeInternal = internalQuery({
  args: {
    challengeId: v.id("challenges"),
    viewerId: v.id("users"),
  },
  handler: async (ctx, args) => {
    return { items: await buildFeedbackRows(ctx, args.challengeId, args.viewerId) };
  },
});

export const getByIdInternal = internalQuery({
  args: {
    feedbackId: v.id("feedback"),
  },
  handler: async (ctx, args) => {
    return ctx.db.get(args.feedbackId);
  },
});
