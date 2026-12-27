import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { needsSummary, sendAdminSummary } from "../lib/adminSummary";

/** Runs once a day. Each challenge is handled on its own, so one failure can't stop the rest. */
export const sendDaily = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const challenges = await ctx.db.query("challenges").collect();
    for (const challenge of challenges.filter((c) => needsSummary(c, now))) {
      await ctx.scheduler.runAfter(0, internal.mutations.adminSummary.sendForChallenge, {
        challengeId: challenge._id,
      });
    }
  },
});

export const sendForChallenge = internalMutation({
  args: { challengeId: v.id("challenges") },
  returns: v.number(),
  handler: async (ctx, args) => {
    const challenge = await ctx.db.get(args.challengeId);
    return challenge ? sendAdminSummary(ctx, challenge, Date.now()) : 0;
  },
});
