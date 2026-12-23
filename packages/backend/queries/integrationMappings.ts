import { query } from "../_generated/server";
import { v } from "convex/values";
import { isCurrentUserChallengeAdmin } from "../lib/challengeAdmin";

/**
 * List all integration mappings for a challenge
 */
export const listByChallenge = query({
  args: {
    challengeId: v.id("challenges"),
    service: v.optional(v.union(v.literal("strava"), v.literal("apple_health"))),
  },
  handler: async (ctx, args) => {
    if (!(await isCurrentUserChallengeAdmin(ctx, args.challengeId))) return [];

    let mappings = await ctx.db
      .query("integrationMappings")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();

    if (args.service) {
      mappings = mappings.filter((m) => m.service === args.service);
    }

    // Fetch activity type names for each mapping
    const result = await Promise.all(
      mappings.map(async (mapping) => {
        const activityType = await ctx.db.get(mapping.activityTypeId);
        return {
          ...mapping,
          activityTypeName: activityType?.name ?? "Unknown",
        };
      })
    );

    return result;
  },
});

