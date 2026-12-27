import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { isUserLoggedActivity } from "./activityFilters";
import { patchActivity } from "./activityWrites";
import { applyCategoryPointsDelta } from "./categoryPoints";
import { dateOnlyToUtcMs, normalizeDateOnlyInput } from "./dateOnly";
import { applyParticipationScoreDeltaAndRecomputeStreak } from "./participationScoring";
import { calculateFinalActivityScore, extractActivityMetricValue } from "./scoring";
import { applyWeeklyCategoryPointsDeltaFromDate } from "./weeklyCategoryPoints";

type AdminEdit = {
  activityTypeId?: Id<"activityTypes">;
  pointsEarned?: number;
  notes?: string | null;
  loggedDate?: string;
  metrics?: unknown;
};

/** Points under the challenge's rules, or undefined when an admin sets them by hand. */
async function rescore(
  ctx: MutationCtx,
  activity: Doc<"activities">,
  activityType: Doc<"activityTypes">,
  metrics: Record<string, unknown>,
  loggedDate: number,
) {
  if (!isUserLoggedActivity(activity) || activityType.scoringConfig?.type === "variable") return undefined;
  return calculateFinalActivityScore(
    activityType,
    {
      ctx,
      metrics,
      userId: activity.userId,
      challengeId: activity.challengeId,
      loggedDate: new Date(loggedDate),
    },
    {
      selectedOptionalBonuses: metrics.selectedBonuses as string[] | undefined,
      includeMediaBonus: !!activity.triggeredBonuses?.some((b) => b.metric === "media"),
    },
  );
}

/**
 * Applies an admin's edit, updates every total that depends on it, and tells the member.
 * The caller checks that the actor runs the challenge.
 */
export async function applyAdminEdit(
  ctx: MutationCtx,
  { activity, actorId, edit, rescoreIfNeeded = false }: {
    activity: Doc<"activities">;
    actorId: Id<"users">;
    edit: AdminEdit;
    /** Recalculate points when the type or metrics change and no points are given. */
    rescoreIfNeeded?: boolean;
  },
) {
  const { userId, challengeId } = activity;
  const challenge = await ctx.db.get(challengeId);
  if (!challenge) throw new Error("Challenge not found");

  const oldType = await ctx.db.get(activity.activityTypeId);
  const newType = edit.activityTypeId ? await ctx.db.get(edit.activityTypeId) : oldType;
  if (edit.activityTypeId && newType?.challengeId !== challengeId) {
    throw new Error("Activity type not found or does not belong to this challenge");
  }

  const now = Date.now();
  const oldMetrics = (activity.metrics ?? {}) as Record<string, unknown>;
  const newMetrics = (edit.metrics ?? oldMetrics) as Record<string, unknown>;
  const loggedDate =
    edit.loggedDate === undefined
      ? activity.loggedDate
      : dateOnlyToUtcMs(normalizeDateOnlyInput(edit.loggedDate));
  if (Number.isNaN(loggedDate)) throw new Error("The date must be YYYY-MM-DD");
  const typeChanged = newType?._id !== oldType?._id;

  const updates: Parameters<typeof patchActivity>[2] = { updatedAt: now };
  const changes: Record<string, { from: unknown; to: unknown }> = {};

  if (edit.activityTypeId !== undefined) {
    updates.activityTypeId = edit.activityTypeId;
    changes.activityTypeId = { from: activity.activityTypeId, to: edit.activityTypeId };
  }
  if (edit.metrics !== undefined) {
    updates.metrics = edit.metrics;
    changes.metrics = { from: activity.metrics, to: edit.metrics };
  }
  if (edit.loggedDate !== undefined) {
    updates.loggedDate = loggedDate;
    changes.loggedDate = { from: activity.loggedDate, to: loggedDate };
  }
  if (edit.notes !== undefined) {
    // null clears the notes.
    updates.notes = edit.notes === null ? undefined : edit.notes;
    changes.notes = { from: activity.notes, to: edit.notes };
  }

  let points = edit.pointsEarned;
  if (points === undefined && rescoreIfNeeded && newType && (typeChanged || edit.metrics !== undefined)) {
    const score = await rescore(ctx, activity, newType, newMetrics, loggedDate);
    if (score) {
      points = score.pointsEarned;
      updates.triggeredBonuses = score.triggeredBonuses.length > 0 ? score.triggeredBonuses : undefined;
    }
  }
  if (points !== undefined) {
    updates.pointsEarned = points;
    changes.pointsEarned = { from: activity.pointsEarned, to: points };
  }
  const pointsEarned = points ?? activity.pointsEarned;

  await patchActivity(ctx, activity._id, updates);

  if (Object.keys(changes).some((key) => key !== "notes")) {
    const metric = (type: Doc<"activityTypes"> | null, metrics: Record<string, unknown>) =>
      type ? extractActivityMetricValue(type, metrics) : 0;
    const before = {
      userId,
      challengeId,
      categoryId: oldType?.categoryId,
      pointsDelta: -activity.pointsEarned,
      metricDelta: -metric(oldType, oldMetrics),
      now,
    };
    const after = {
      userId,
      challengeId,
      categoryId: newType?.categoryId,
      pointsDelta: pointsEarned,
      metricDelta: metric(newType, newMetrics),
      now,
    };
    // Moving to another category or week takes the old amount out and puts the new one in.
    const moved = typeChanged || loggedDate !== activity.loggedDate;
    const week = { challengeStartDate: challenge.startDate };

    if (typeChanged) await applyCategoryPointsDelta(ctx, before);
    if (moved) {
      await applyWeeklyCategoryPointsDeltaFromDate(ctx, { ...before, ...week, loggedDate: activity.loggedDate });
    }
    await applyParticipationScoreDeltaAndRecomputeStreak(ctx, {
      userId,
      challengeId,
      pointsDelta: pointsEarned - activity.pointsEarned,
      streakMinPoints: challenge.streakMinPoints,
      now,
      categoryId: typeChanged ? undefined : newType?.categoryId,
      metricDelta: typeChanged ? undefined : metric(newType, newMetrics) - metric(newType, oldMetrics),
      loggedDate: moved ? undefined : loggedDate,
      challengeStartDate: moved ? undefined : challenge.startDate,
    });
    if (typeChanged) await applyCategoryPointsDelta(ctx, after);
    if (moved) await applyWeeklyCategoryPointsDeltaFromDate(ctx, { ...after, ...week, loggedDate });
  }

  await ctx.db.insert("activityFlagHistory", {
    activityId: activity._id,
    actorId,
    actionType: "edit",
    payload: changes,
    createdAt: now,
  });
  await ctx.db.insert("notifications", {
    userId,
    actorId,
    type: "admin_edit",
    data: { activityId: activity._id, changes },
    createdAt: now,
  });

  return { success: true, pointsEarned };
}
