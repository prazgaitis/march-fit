import { internalMutation, mutation, type MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import { requireChallengeAdmin } from "../lib/challengeAdmin";
import { requireCurrentUser } from "../lib/ids";
import type { Id } from "../_generated/dataModel";
import { reportLatencyIfExceeded } from "../lib/latencyMonitoring";
import { applyParticipationScoreDeltaAndRecomputeStreak } from "../lib/participationScoring";
import { dateOnlyToUtcMs, normalizeDateOnlyInput } from "../lib/dateOnly";
import { deleteActivity, patchActivity } from "../lib/activityWrites";
import { applyAdminEdit } from "../lib/adminEdit";
import { applyCategoryPointsDelta } from "../lib/categoryPoints";
import { applyWeeklyCategoryPointsDeltaFromDate } from "../lib/weeklyCategoryPoints";
import { extractActivityMetricValue } from "../lib/scoring";

async function requireChallengeAdminForActivity(
  ctx: MutationCtx,
  activityId: Id<"activities">,
) {
  const user = await requireCurrentUser(ctx);

  const activity = await ctx.db.get(activityId);
  if (!activity || activity.deletedAt) {
    throw new Error("Activity not found");
  }

  await requireChallengeAdmin(ctx, activity.challengeId);

  return { user, activity };
}

// Internal mutation to delete a challenge and all related data (for scripts/migrations)
export const deleteChallenge = internalMutation({
  args: {
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    const challenge = await ctx.db.get(args.challengeId);
    if (!challenge) {
      return { success: false, error: "Challenge not found" };
    }

    // Delete related data in order
    // 1. Activities
    const activities = await ctx.db
      .query("activities")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();
    for (const activity of activities) {
      // Delete likes for this activity
      const likes = await ctx.db
        .query("likes")
        .withIndex("activityId", (q) => q.eq("activityId", activity._id))
        .collect();
      for (const like of likes) {
        await ctx.db.delete(like._id);
      }
      // Delete comments for this activity
      const comments = await ctx.db
        .query("comments")
        .withIndex("activityId", (q) => q.eq("activityId", activity._id))
        .collect();
      for (const comment of comments) {
        await ctx.db.delete(comment._id);
      }
      await deleteActivity(ctx, activity._id);
    }

    // 2. Activity types
    const activityTypes = await ctx.db
      .query("activityTypes")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();
    for (const at of activityTypes) {
      await ctx.db.delete(at._id);
    }

    // 3. User challenges (participations)
    const participations = await ctx.db
      .query("userChallenges")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();
    for (const p of participations) {
      await ctx.db.delete(p._id);
    }

    // 4. Bonus rules
    const bonusRules = await ctx.db
      .query("bonusRules")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();
    for (const br of bonusRules) {
      await ctx.db.delete(br._id);
    }

    // 5. Finally delete the challenge
    await ctx.db.delete(args.challengeId);

    return { success: true, deletedChallenge: challenge.name };
  },
});

// Update resolution status of a flagged activity
export const updateFlagResolution = mutation({
  args: {
    activityId: v.id("activities"),
    status: v.union(
      v.literal("pending"),
      v.literal("resolved")
    ),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireChallengeAdminForActivity(ctx, args.activityId);

    const now = Date.now();

    // Update activity
    await patchActivity(ctx, args.activityId, {
      resolutionStatus: args.status,
      resolutionNotes: args.notes,
      resolvedAt: args.status === "resolved" ? now : undefined,
      resolvedById: args.status === "resolved" ? user._id : undefined,
      flagged: args.status !== "resolved",
      updatedAt: now,
    });

    // Add history entry
    await ctx.db.insert("activityFlagHistory", {
      activityId: args.activityId,
      actorId: user._id,
      actionType: "resolution",
      payload: {
        status: args.status,
        notes: args.notes ?? null,
      },
      createdAt: now,
    });

    return { success: true };
  },
});

// Add admin comment to an activity
export const addAdminComment = mutation({
  args: {
    activityId: v.id("activities"),
    comment: v.string(),
    visibility: v.union(v.literal("internal"), v.literal("participant")),
  },
  handler: async (ctx, args) => {
    const { user, activity } = await requireChallengeAdminForActivity(
      ctx,
      args.activityId,
    );

    const now = Date.now();

    // Insert into generalized comments table
    await ctx.db.insert("comments", {
      parentType: "flagged_activity",
      activityId: args.activityId,
      userId: user._id,
      content: args.comment,
      visibility: args.visibility,
      createdAt: now,
      updatedAt: now,
    });

    // Keep legacy field for backward compat
    await patchActivity(ctx, args.activityId, {
      adminComment: args.comment,
      adminCommentVisibility: args.visibility,
      updatedAt: now,
    });

    // Add history entry
    await ctx.db.insert("activityFlagHistory", {
      activityId: args.activityId,
      actorId: user._id,
      actionType: "comment",
      payload: {
        comment: args.comment,
        visibility: args.visibility,
      },
      createdAt: now,
    });

    // Create notification for participant if visibility is "participant"
    if (args.visibility === "participant") {
      await ctx.db.insert("notifications", {
        userId: activity.userId,
        actorId: user._id,
        type: "admin_comment",
        data: {
          activityId: args.activityId,
          comment: args.comment,
        },
        createdAt: now,
      });
    }

    return { success: true };
  },
});

// Admin edit activity details
export const adminEditActivity = mutation({
  args: {
    activityId: v.id("activities"),
    activityTypeId: v.optional(v.id("activityTypes")),
    pointsEarned: v.optional(v.number()),
    notes: v.optional(v.union(v.string(), v.null())),
    loggedDate: v.optional(v.string()),
    metrics: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const startedAt = Date.now();
    let resolvedChallengeId: string | undefined;
    let resolvedUserId: string | undefined;
    try {
      const { user, activity } = await requireChallengeAdminForActivity(
        ctx,
        args.activityId,
      );
      resolvedChallengeId = String(activity.challengeId);
      resolvedUserId = String(activity.userId);

      const { activityId: _, ...edit } = args;
      return await applyAdminEdit(ctx, { activity, actorId: user._id, edit });
    } finally {
      reportLatencyIfExceeded({
        operation: "mutations.admin.adminEditActivity",
        startedAt,
        challengeId: resolvedChallengeId,
        userId: resolvedUserId,
      });
    }
  },
});

// Admin delete (soft-delete) an activity
export const adminDeleteActivity = mutation({
  args: {
    activityId: v.id("activities"),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const startedAt = Date.now();
    let resolvedChallengeId: string | undefined;
    let resolvedUserId: string | undefined;
    try {
      const { user, activity } = await requireChallengeAdminForActivity(
        ctx,
        args.activityId,
      );
      resolvedChallengeId = String(activity.challengeId);
      resolvedUserId = String(activity.userId);

      const now = Date.now();
      await ctx.runMutation(internal.mutations.activities.removeInternal, {
        activityId: args.activityId,
        deletedById: user._id,
        deletedReason: args.reason ?? "admin_delete",
      });

      // Add history entry
      await ctx.db.insert("activityFlagHistory", {
        activityId: args.activityId,
        actorId: user._id,
        actionType: "edit",
        payload: { action: "deleted", reason: args.reason ?? "admin_delete" },
        createdAt: now,
      });

      return { success: true };
    } finally {
      reportLatencyIfExceeded({
        operation: "mutations.admin.adminDeleteActivity",
        startedAt,
        challengeId: resolvedChallengeId,
        userId: resolvedUserId,
      });
    }
  },
});

// Admin log activity on behalf of a user
export const adminLogActivityForUser = mutation({
  args: {
    challengeId: v.id("challenges"),
    userId: v.id("users"),
    activityTypeId: v.id("activityTypes"),
    loggedDate: v.string(),
    pointsOverride: v.optional(v.number()),
    metrics: v.optional(v.any()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const startedAt = Date.now();
    try {
      await requireChallengeAdmin(ctx, args.challengeId);

      const result = await ctx.runMutation(
        internal.mutations.activities.logForUserInternal,
        {
          challengeId: args.challengeId,
          userId: args.userId,
          activityTypeId: args.activityTypeId,
          loggedDate: args.loggedDate,
          pointsOverride: args.pointsOverride,
          metrics: args.metrics,
          notes: args.notes,
        },
      );

      return { success: true, activityId: result.id, pointsEarned: result.pointsEarned };
    } finally {
      reportLatencyIfExceeded({
        operation: "mutations.admin.adminLogActivityForUser",
        startedAt,
        challengeId: String(args.challengeId),
        userId: String(args.userId),
      });
    }
  },
});
