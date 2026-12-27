import { v, type ObjectType } from "convex/values";
import { internalQuery, query, type QueryCtx } from "../_generated/server";
import { isCurrentUserChallengeAdmin } from "../lib/challengeAdmin";
import { findUnusual, reviewEvidence, susFor } from "../lib/flagReview";
import { SUS_REVIEW_SCORE } from "../lib/susScore";

const listArgs = {
  challengeId: v.id("challenges"),
  days: v.optional(v.number()),
  minScore: v.optional(v.number()),
};

function loadUnusual(ctx: QueryCtx, args: ObjectType<typeof listArgs>) {
  return findUnusual(ctx, args.challengeId, {
    days: Math.min(14, Math.max(1, args.days ?? 7)),
    minScore: Math.max(1, args.minScore ?? SUS_REVIEW_SCORE),
    now: Date.now(),
  });
}

/** Activities nobody flagged that look worth checking. Admins only: members never see scores. */
export const listUnusual = query({
  args: listArgs,
  handler: async (ctx, args) =>
    (await isCurrentUserChallengeAdmin(ctx, args.challengeId)) ? loadUnusual(ctx, args) : [],
});

/** For the HTTP API, which checks the API key and admin role itself. */
export const listUnusualInternal = internalQuery({ args: listArgs, handler: loadUnusual });

/** An activity's score for the challenge's admins, or null for everyone else. */
export const getSusScore = query({
  args: { activityId: v.id("activities") },
  handler: async (ctx, args) => {
    const activity = await ctx.db.get(args.activityId);
    if (!activity || activity.deletedAt) return null;
    return (await isCurrentUserChallengeAdmin(ctx, activity.challengeId)) ? susFor(ctx, activity) : null;
  },
});

/** For the HTTP API, which checks the API key and admin role itself. */
export const getEvidenceInternal = internalQuery({
  args: { activityId: v.id("activities") },
  handler: async (ctx, args) => {
    const activity = await ctx.db.get(args.activityId);
    return activity && !activity.deletedAt ? reviewEvidence(ctx, activity) : null;
  },
});
