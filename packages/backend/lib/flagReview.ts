import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isUserLoggedActivity, notDeleted } from "./activityFilters";
import { patchActivity } from "./activityWrites";
import { formatDateOnlyFromUtcMs } from "./dateOnly";
import { maxHeartRateFor } from "./importedWorkout";
import { insertNotification } from "./notifications";
import { susScore, type SusScore } from "./susScore";
import { getChallengeWeekNumber } from "./weeks";

const PAST_DECISIONS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

const countsForDay = (activity: Doc<"activities">) =>
  isUserLoggedActivity(activity) && activity.pointsEarned > 0;

async function memberDay(ctx: QueryCtx, { userId, challengeId, loggedDate }: Doc<"activities">) {
  return ctx.db
    .query("activities")
    .withIndex("by_user_challenge_date", (q) =>
      q.eq("userId", userId).eq("challengeId", challengeId).eq("loggedDate", loggedDate),
    )
    .filter(notDeleted)
    .collect();
}

function scoreActivity(
  activity: Doc<"activities">,
  activityType: Doc<"activityTypes"> | null,
  challenge: Doc<"challenges"> | null,
  dayPoints: number,
  maxHeartRate: number | null,
): SusScore {
  if (!activityType || !isUserLoggedActivity(activity)) return { score: 0, reasons: [] };
  return susScore({
    ...activity,
    activityType,
    streakMinPoints: challenge?.streakMinPoints ?? 0,
    dayPoints,
    maxHeartRate,
  });
}

export async function susFor(ctx: QueryCtx, activity: Doc<"activities">): Promise<SusScore> {
  const [activityType, challenge, day, maxHeartRate] = await Promise.all([
    ctx.db.get(activity.activityTypeId),
    ctx.db.get(activity.challengeId),
    memberDay(ctx, activity),
    maxHeartRateFor(ctx, activity.userId),
  ]);
  const dayPoints = day.filter(countsForDay).reduce((sum, a) => sum + a.pointsEarned, 0);
  return scoreActivity(activity, activityType, challenge, dayPoints, maxHeartRate);
}

/** Recent activities worth a look that nobody has flagged or reviewed yet, highest score first. */
export async function findUnusual(
  ctx: QueryCtx,
  challengeId: Id<"challenges">,
  { days, minScore, now }: { days: number; minScore: number; now: number },
) {
  const [challenge, types, activities] = await Promise.all([
    ctx.db.get(challengeId),
    ctx.db
      .query("activityTypes")
      .withIndex("challengeId", (q) => q.eq("challengeId", challengeId))
      .collect(),
    // By when they were logged, so late entries for an earlier day are included.
    ctx.db
      .query("activities")
      .withIndex("challengeId", (q) =>
        q.eq("challengeId", challengeId).gt("_creationTime", now - days * DAY_MS),
      )
      .filter(notDeleted)
      .collect(),
  ]);
  const typeById = new Map(types.map((type) => [type._id, type]));
  const dayKey = (a: Doc<"activities">) => `${a.userId}:${a.loggedDate}`;
  const dayPoints = new Map<string, number>();
  for (const a of activities.filter(countsForDay)) {
    dayPoints.set(dayKey(a), (dayPoints.get(dayKey(a)) ?? 0) + a.pointsEarned);
  }

  const open = activities.filter((a) => countsForDay(a) && !a.flagged && !a.resolvedAt);
  const heartRates = new Map(
    await Promise.all(
      [...new Set(open.filter((a) => a.metrics?.average_heartrate).map((a) => a.userId))].map(
        async (userId) => [userId, await maxHeartRateFor(ctx, userId)] as const,
      ),
    ),
  );
  const found = open
    .map((activity) => {
      const type = typeById.get(activity.activityTypeId) ?? null;
      const max = heartRates.get(activity.userId) ?? null;
      return { activity, type, sus: scoreActivity(activity, type, challenge, dayPoints.get(dayKey(activity)) ?? 0, max) };
    })
    .filter(({ sus }) => sus.score >= minScore)
    .sort((a, b) => b.sus.score - a.sus.score || b.activity.createdAt - a.activity.createdAt)
    .slice(0, 100);

  return Promise.all(
    found.map(async ({ activity, type, sus }) => {
      const user = await ctx.db.get(activity.userId);
      return {
        activity: {
          id: activity._id,
          pointsEarned: activity.pointsEarned,
          loggedDate: activity.loggedDate,
          createdAt: activity.createdAt,
          metrics: activity.metrics,
          source: activity.source,
          resolutionStatus: activity.resolutionStatus,
        },
        participant: { id: activity.userId, name: user?.name ?? user?.username, avatarUrl: user?.avatarUrl },
        activityType: type ? { id: type._id, name: type.name } : null,
        sus,
      };
    }),
  );
}

async function pastDecisions(ctx: QueryCtx, activity: Doc<"activities">) {
  const decided = await ctx.db
    .query("activities")
    .withIndex("challengeFlaggedAt", (q) =>
      q.eq("challengeId", activity.challengeId).gt("flaggedAt", 0),
    )
    .order("desc")
    .filter((q) =>
      q.and(notDeleted(q), q.eq(q.field("resolutionStatus"), "resolved"), q.neq(q.field("_id"), activity._id)),
    )
    .take(100);

  const decisions = await Promise.all(
    decided.map(async (past) => {
      const history = await ctx.db
        .query("activityFlagHistory")
        .withIndex("activityId", (q) => q.eq("activityId", past._id))
        .collect();
      const edits = history.filter((h) => h.actionType === "edit").map((h) => h.payload ?? {});
      const typeIds = [past.activityTypeId, ...edits.map((e) => e.activityTypeId?.from)];
      return { past, history, edits, sameType: typeIds.includes(activity.activityTypeId) };
    }),
  );
  decisions.sort(
    (a, b) => Number(b.sameType) - Number(a.sameType) || (b.past.resolvedAt ?? 0) - (a.past.resolvedAt ?? 0),
  );

  const typeName = async (id: Id<"activityTypes">) => (await ctx.db.get(id))?.name ?? null;
  return Promise.all(
    decisions.slice(0, PAST_DECISIONS).map(async ({ past, history, edits }) => ({
      activityId: past._id,
      activityType: await typeName(past.activityTypeId),
      metrics: past.metrics,
      pointsEarned: past.pointsEarned,
      flagReason: past.flaggedReason,
      changes: await Promise.all(
        edits.map(async ({ activityTypeId, notes: _notes, ...rest }) => ({
          ...rest,
          ...(activityTypeId && {
            activityType: { from: await typeName(activityTypeId.from), to: await typeName(activityTypeId.to) },
          }),
        })),
      ),
      comments: history.filter((h) => h.actionType === "comment").map((h) => h.payload?.comment),
      resolutionNotes: past.resolutionNotes,
    })),
  );
}

/** What an admin needs to judge an activity, beyond the activity itself. */
export async function reviewEvidence(ctx: QueryCtx, activity: Doc<"activities">) {
  const [challenge, type, day, recording, comments, maxHeartRate, sus, past] = await Promise.all([
    ctx.db.get(activity.challengeId),
    ctx.db.get(activity.activityTypeId),
    memberDay(ctx, activity),
    ctx.db
      .query("activityExternalData")
      .withIndex("activityId", (q) => q.eq("activityId", activity._id))
      .first(),
    ctx.db
      .query("comments")
      .withIndex("activityId", (q) => q.eq("activityId", activity._id))
      .filter(notDeleted)
      .collect(),
    maxHeartRateFor(ctx, activity.userId),
    susFor(ctx, activity),
    pastDecisions(ctx, activity),
  ]);
  const raw = recording?.externalData;

  return {
    sus,
    rule: type && {
      name: type.name,
      description: type.description,
      scoringConfig: type.scoringConfig,
      bonusThresholds: type.bonusThresholds,
      validWeeks: type.validWeeks,
      maxPerChallenge: type.maxPerChallenge,
    },
    loggedFor: formatDateOnlyFromUtcMs(activity.loggedDate),
    challengeWeek: challenge && getChallengeWeekNumber(challenge.startDate, activity.loggedDate),
    heartRate: {
      average: activity.metrics?.average_heartrate ?? null,
      max: activity.metrics?.max_heartrate ?? null,
      memberMax: maxHeartRate,
    },
    recording: raw
      ? {
          name: raw.name,
          sport: raw.sport_type,
          startedAt: raw.start_date_local,
          movingSeconds: raw.moving_time,
          elapsedSeconds: raw.elapsed_time,
          enteredByHand: raw.manual,
        }
      : null,
    comments: await Promise.all(
      comments.map(async (comment) => {
        const author = await ctx.db.get(comment.userId);
        return {
          author: author?.name ?? author?.username,
          byMember: comment.userId === activity.userId,
          visibility: comment.parentType === "flagged_activity" ? (comment.visibility ?? "internal") : "everyone",
          content: comment.content,
          createdAt: comment.createdAt,
        };
      }),
    ),
    sameDay: await Promise.all(
      day
        .filter((a) => a._id !== activity._id)
        .map(async (a) => ({
          activityId: a._id,
          activityType: (await ctx.db.get(a.activityTypeId))?.name,
          metrics: a.metrics,
          pointsEarned: a.pointsEarned,
          source: a.source,
        })),
    ),
    pastDecisions: past,
  };
}

type AdminAction = { activity: Doc<"activities">; actorId: Id<"users"> };

/** The caller checks that the actor runs the challenge. */
export async function setFlagResolution(
  ctx: MutationCtx,
  { activity, actorId, status, notes }: AdminAction & { status: "pending" | "resolved"; notes?: string },
) {
  const now = Date.now();
  const resolved = status === "resolved";
  await patchActivity(ctx, activity._id, {
    resolutionStatus: status,
    resolutionNotes: notes,
    resolvedAt: resolved ? now : undefined,
    resolvedById: resolved ? actorId : undefined,
    flagged: !resolved,
    updatedAt: now,
  });
  await ctx.db.insert("activityFlagHistory", {
    activityId: activity._id,
    actorId,
    actionType: "resolution",
    payload: { status, notes: notes ?? null },
    createdAt: now,
  });
}

/** The caller checks that the actor runs the challenge. */
export async function addFlagComment(
  ctx: MutationCtx,
  { activity, actorId, comment, visibility }: AdminAction & { comment: string; visibility: "internal" | "participant" },
) {
  const now = Date.now();
  await ctx.db.insert("comments", {
    parentType: "flagged_activity",
    activityId: activity._id,
    userId: actorId,
    content: comment,
    visibility,
    createdAt: now,
    updatedAt: now,
  });

  // Keep legacy field for backward compat
  await patchActivity(ctx, activity._id, {
    adminComment: comment,
    adminCommentVisibility: visibility,
    updatedAt: now,
  });
  await ctx.db.insert("activityFlagHistory", {
    activityId: activity._id,
    actorId,
    actionType: "comment",
    payload: { comment, visibility },
    createdAt: now,
  });

  if (visibility === "participant") {
    await insertNotification(ctx, {
      userId: activity.userId,
      actorId,
      type: "admin_comment",
      data: { activityId: activity._id, comment },
      createdAt: now,
    });
  }
}
