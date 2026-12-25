import { internalQuery, query } from "../_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { coerceDateOnlyToString, formatDateOnlyFromUtcMs } from "../lib/dateOnly";
import { notDeleted, withoutAdminNotes, isUserLoggedActivity, isPrEligibleKind } from "../lib/activityFilters";
import { ageDecade } from "../lib/heartRate";
import { getCurrentUser } from "../lib/ids";
import { maxHeartRateFor } from "../lib/importedWorkout";
import { aggregateDailyStreakPoints, computeStreak } from "../lib/streak";
import { hiddenUserIds } from "../lib/blocks";
import { canViewChallenge } from "../lib/challengeAccess";
import { countActivityComments } from "../lib/comments";

/**
 * Get current authenticated user
 * Links Better Auth users to our users table via email
 */
export const current = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return null;
    }

    // Look up user by email (Better Auth provides email in the identity)
    if (identity.email) {
      return await ctx.db
        .query("users")
        .withIndex("email", (q) => q.eq("email", identity.email as string))
        .first();
    }

    return null;
  },
});

/** The signed-in member's age range and max heart rate. Never returns anyone else's. */
export const heartRate = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return {
      ageDecade: ageDecade(user.age),
      maxHeartRate: await maxHeartRateFor(ctx, user._id),
    };
  },
});

export const getByEmail = internalQuery({
  args: {
    email: v.string(),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", args.email))
      .first();
  },
});

/**
 * Get user by ID
 */
export const getById = internalQuery({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.userId);
  },
});


/**
 * Get user profile with challenge-specific stats
 */
export const getProfile = query({
  args: {
    userId: v.id("users"),
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    if (!(await canViewChallenge(ctx, args.challengeId))) return null;

    const [user, challenge, participation] = await Promise.all([
      ctx.db.get(args.userId),
      ctx.db.get(args.challengeId),
      ctx.db
        .query("userChallenges")
        .withIndex("userChallengeUnique", (q) =>
          q.eq("userId", args.userId).eq("challengeId", args.challengeId)
        )
        .first(),
    ]);

    if (!user || !challenge) {
      return null;
    }

    // Get all participations in this challenge for ranking
    const allParticipations = await ctx.db
      .query("userChallenges")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();
    const sortedParticipations = allParticipations
      .filter((p) => !p.leftAt)
      .sort((a, b) => b.totalPoints - a.totalPoints);
    const rank = participation && !participation.leftAt
      ? sortedParticipations.findIndex((p) => p.userId === args.userId) + 1
      : null;
    const participationPoints = participation?.totalPoints ?? 0;

    const hidden = (
      await hiddenUserIds(ctx, await getCurrentUser(ctx), args.challengeId)
    ).has(args.userId);

    // Get activity count for this user in this challenge
    const activities = await ctx.db
      .query("activities")
      .withIndex("userId", (q) => q.eq("userId", args.userId))
      .filter(notDeleted)
      .collect();

    const challengeActivities = activities.filter(
      (a) => a.challengeId === args.challengeId
    );

    const activityTypeIds = Array.from(
      new Set(challengeActivities.map((activity) => activity.activityTypeId))
    );
    const activityTypeEntries = await Promise.all(
      activityTypeIds.map(async (activityTypeId) => [
        activityTypeId,
        await ctx.db.get(activityTypeId),
      ] as const)
    );
    const activityTypeMap = new Map(activityTypeEntries);

    // Build daily streak points and running streak count for calendar
    const dailyPointsMap = aggregateDailyStreakPoints(
      challengeActivities,
      (id) => activityTypeMap.get(id as typeof activityTypeIds[number])?.contributesToStreak ?? false,
    );
    const streakResult = computeStreak(dailyPointsMap, challenge.streakMinPoints);

    const dailyStreakPoints: Record<string, number> = {};
    for (const [ms, pts] of dailyPointsMap) {
      dailyStreakPoints[formatDateOnlyFromUtcMs(ms)] = pts;
    }
    const dailyStreakCount: Record<string, number> = {};
    for (const [ms, count] of streakResult.dailyStreakCount) {
      dailyStreakCount[formatDateOnlyFromUtcMs(ms)] = count;
    }

    // Get recent activities (last 5)
    const recentActivities = challengeActivities
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, hidden ? 0 : 5);

    // Enrich recent activities with activity type names and resolved media URLs
    const enrichedActivities = await Promise.all(
      recentActivities.map(async (activity) => {
        const mediaUrls =
          activity.mediaIds && activity.mediaIds.length > 0
            ? (
                await Promise.all(
                  activity.mediaIds.map((storageId) =>
                    ctx.storage.getUrl(storageId),
                  ),
                )
              ).filter((url): url is string => url !== null)
            : [];

        return {
          ...withoutAdminNotes(activity),
          activityTypeName:
            activityTypeMap.get(activity.activityTypeId)?.name ?? "Unknown",
          isNegative:
            activityTypeMap.get(activity.activityTypeId)?.isNegative ?? false,
          mediaUrls,
          cloudinaryPublicIds: activity.cloudinaryPublicIds ?? [],
          optimizedMediaIds: activity.optimizedMediaIds ?? [],
        };
      }),
    );

    // Compute PR day (the day with the highest total points).
    // Only count PR-eligible activities (core, special, penalty) — excludes bonus
    // activities like mindfulness, mini-game bonuses, category leader, etc.
    const totalsByDay = new Map<string, number>();
    for (const activity of challengeActivities) {
      if (!isUserLoggedActivity(activity)) continue;
      const activityType = activityTypeMap.get(activity.activityTypeId);
      if (!isPrEligibleKind(activityType?.kind)) continue;
      const dayKey = formatDateOnlyFromUtcMs(activity.loggedDate);
      totalsByDay.set(dayKey, (totalsByDay.get(dayKey) ?? 0) + activity.pointsEarned);
    }

    let prDayKey: string | null = null;
    let prDayPoints = Number.NEGATIVE_INFINITY;
    for (const [dayKey, dayPoints] of totalsByDay.entries()) {
      if (
        dayPoints > prDayPoints ||
        (dayPoints === prDayPoints && prDayKey !== null && dayKey > prDayKey)
      ) {
        prDayKey = dayKey;
        prDayPoints = dayPoints;
      }
    }

    const prDayActivities = prDayKey && !hidden
      ? challengeActivities
          .filter(
            (activity) =>
              formatDateOnlyFromUtcMs(activity.loggedDate) === prDayKey &&
              isUserLoggedActivity(activity) &&
              isPrEligibleKind(activityTypeMap.get(activity.activityTypeId)?.kind)
          )
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((activity) => ({
            id: activity._id,
            activityTypeName:
              activityTypeMap.get(activity.activityTypeId)?.name ?? "Unknown",
            loggedDate: activity.loggedDate,
            pointsEarned: activity.pointsEarned,
            createdAt: activity.createdAt,
          }))
      : [];

    // Get latest badge for this user in this challenge
    const userBadges = await ctx.db
      .query("userBadges")
      .withIndex("userId", (q) => q.eq("userId", args.userId))
      .collect();
    const challengeBadges = userBadges
      .filter((ub) => ub.challengeId === args.challengeId)
      .sort((a, b) => b.awardedAt - a.awardedAt);
    const latestUserBadge = challengeBadges[0] ?? null;
    const latestBadge = latestUserBadge
      ? await ctx.db.get(latestUserBadge.badgeId)
      : null;

    return {
      user: {
        id: user._id,
        username: user.username,
        name: user.name,
        avatarUrl: user.avatarUrl,
        location: user.location ?? null,
        createdAt: user.createdAt,
      },
      latestBadge: latestBadge
        ? { name: latestBadge.name, imagePublicId: latestBadge.imagePublicId ?? null, icon: latestBadge.icon ?? null }
        : null,
      challenge: {
        id: challenge._id,
        name: challenge.name,
        wrappedEnabled: challenge.wrappedEnabled ?? false,
      },
      participation: participation
        ? {
            totalPoints: participationPoints,
            currentStreak: participation.currentStreak,
            joinedAt: participation.joinedAt,
            rank,
            totalParticipants: sortedParticipations.length,
            inviteCount: participation.inviteCount ?? 0,
          }
        : null,
      stats: {
        totalActivities: challengeActivities.length,
        recentActivities: enrichedActivities,
        prDay: prDayKey
          ? {
              date: prDayKey,
              totalPoints: prDayPoints,
              activities: prDayActivities,
            }
          : null,
      },
      streakCalendar: {
        startDate: coerceDateOnlyToString(challenge.startDate),
        endDate: coerceDateOnlyToString(challenge.endDate),
        streakMinPoints: challenge.streakMinPoints,
        dailyPoints: dailyStreakPoints,
        dailyStreakCount,
        totalStreakBonusPoints: streakResult.totalStreakBonus,
      },
    };
  },
});

/**
 * Get global user profile (across all challenges)
 */
export const getGlobalProfile = internalQuery({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) {
      return null;
    }

    // Get all participations for this user
    const participations = await ctx.db
      .query("userChallenges")
      .withIndex("userId", (q) => q.eq("userId", args.userId))
      .collect();

    // Get all activities for this user
    const activities = await ctx.db
      .query("activities")
      .withIndex("userId", (q) => q.eq("userId", args.userId))
      .filter(notDeleted)
      .collect();
    const pointsByChallenge = new Map<string, number>();
    for (const activity of activities) {
      const key = activity.challengeId as string;
      pointsByChallenge.set(
        key,
        (pointsByChallenge.get(key) ?? 0) + activity.pointsEarned
      );
    }

    // Calculate totals
    const totalActivities = activities.length;
    const totalPoints = activities.reduce((sum, activity) => sum + activity.pointsEarned, 0);

    // Get challenge details for participations
    const participationsWithChallenges = await Promise.all(
      participations.map(async (p) => {
        const challenge = await ctx.db.get(p.challengeId);
        return {
          challenge: challenge
            ? {
                id: challenge._id,
                name: challenge.name,
                startDate: coerceDateOnlyToString(challenge.startDate),
                endDate: coerceDateOnlyToString(challenge.endDate),
              }
            : null,
          totalPoints: pointsByChallenge.get(p.challengeId as string) ?? 0,
          currentStreak: p.currentStreak,
          joinedAt: p.joinedAt,
        };
      })
    );

    // Filter out nulls and sort by joinedAt descending
    const validParticipations = participationsWithChallenges
      .filter((p) => p.challenge !== null)
      .sort((a, b) => b.joinedAt - a.joinedAt);

    // Get recent activities (last 10) with challenge names
    const recentActivities = activities
      .sort((a, b) => b.loggedDate - a.loggedDate || b.createdAt - a.createdAt)
      .slice(0, 10);

    const recentActivitiesWithChallenges = await Promise.all(
      recentActivities.map(async (activity) => {
        const challenge = await ctx.db.get(activity.challengeId);
        return {
          activity: {
            id: activity._id,
            loggedDate: activity.loggedDate,
            pointsEarned: activity.pointsEarned,
            notes: activity.notes,
          },
          challenge: challenge
            ? {
                id: challenge._id,
                name: challenge.name,
              }
            : null,
        };
      })
    );

    return {
      user: {
        id: user._id,
        username: user.username,
        name: user.name,
        avatarUrl: user.avatarUrl,
        createdAt: user.createdAt,
      },
      stats: {
        totalActivities,
        totalPoints,
      },
      participations: validParticipations,
      recentActivities: recentActivitiesWithChallenges.filter(
        (a) => a.challenge !== null
      ),
    };
  },
});

/**
 * Get paginated activities for a user in a challenge
 */
export const getActivities = query({
  args: {
    userId: v.id("users"),
    challengeId: v.id("challenges"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const nothing = { page: [], isDone: true, continueCursor: null };
    if (!(await canViewChallenge(ctx, args.challengeId))) return nothing;
    const hidden = await hiddenUserIds(ctx, await getCurrentUser(ctx), args.challengeId);
    if (hidden.has(args.userId)) return nothing;

    // We need to filter by both userId and challengeId
    // First get all activities for this user, then filter
    const activities = await ctx.db
      .query("activities")
      .withIndex("userId", (q) => q.eq("userId", args.userId))
      .filter(notDeleted)
      .order("desc")
      .collect();

    // Filter to just this challenge
    const challengeActivities = activities.filter(
      (a) => a.challengeId === args.challengeId
    );

    // Manual pagination
    const startIndex = args.paginationOpts.cursor
      ? parseInt(args.paginationOpts.cursor)
      : 0;
    const numItems = args.paginationOpts.numItems;
    const pageActivities = challengeActivities.slice(
      startIndex,
      startIndex + numItems
    );

    // Enrich with activity type and like/comment counts
    const enrichedPage = await Promise.all(
      pageActivities.map(async (activity) => {
        const [activityType, likeCount, commentCount] = await Promise.all([
          ctx.db.get(activity.activityTypeId),
          ctx.db
            .query("likes")
            .withIndex("activityId", (q) => q.eq("activityId", activity._id))
            .collect()
            .then((likes) => likes.length),
          countActivityComments(ctx, activity._id),
        ]);

        return {
          activity: withoutAdminNotes(activity),
          activityType: activityType
            ? { id: activityType._id, name: activityType.name }
            : null,
          likes: likeCount,
          comments: commentCount,
        };
      })
    );

    const hasMore = startIndex + numItems < challengeActivities.length;

    return {
      page: enrichedPage,
      isDone: !hasMore,
      continueCursor: hasMore ? String(startIndex + numItems) : null,
    };
  },
});

/**
 * Get a full points ledger for a user in a challenge.
 * Returns all activities grouped by day with streak bonus per day.
 */
export const getLedger = query({
  args: {
    userId: v.id("users"),
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    if (!(await canViewChallenge(ctx, args.challengeId))) return null;
    const hidden = await hiddenUserIds(ctx, await getCurrentUser(ctx), args.challengeId);
    if (hidden.has(args.userId)) return null;

    const [user, challenge] = await Promise.all([
      ctx.db.get(args.userId),
      ctx.db.get(args.challengeId),
    ]);

    if (!user || !challenge) return null;

    const participation = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q) =>
        q.eq("userId", args.userId).eq("challengeId", args.challengeId)
      )
      .first();

    if (!participation) return null;

    const activities = await ctx.db
      .query("activities")
      .withIndex("userId", (q) => q.eq("userId", args.userId))
      .filter(notDeleted)
      .collect();

    const challengeActivities = activities.filter(
      (a) => a.challengeId === args.challengeId
    );

    // Build activity type map
    const activityTypeIds = Array.from(
      new Set(challengeActivities.map((a) => a.activityTypeId))
    );
    const activityTypeEntries = await Promise.all(
      activityTypeIds.map(
        async (id) => [id, await ctx.db.get(id)] as const
      )
    );
    const activityTypeMap = new Map(activityTypeEntries);

    // Compute streak data
    const dailyPointsMap = aggregateDailyStreakPoints(
      challengeActivities,
      (id) =>
        activityTypeMap.get(id as typeof activityTypeIds[number])
          ?.contributesToStreak ?? false,
    );
    const streakResult = computeStreak(dailyPointsMap, challenge.streakMinPoints);

    // Group activities by day
    const dayMap = new Map<
      string,
      {
        dateMs: number;
        activities: typeof challengeActivities;
      }
    >();

    for (const activity of challengeActivities) {
      const dayKey = formatDateOnlyFromUtcMs(activity.loggedDate);
      let entry = dayMap.get(dayKey);
      if (!entry) {
        entry = { dateMs: activity.loggedDate, activities: [] };
        dayMap.set(dayKey, entry);
      }
      entry.activities.push(activity);
    }

    // Build ledger days sorted most recent first
    const days = Array.from(dayMap.entries())
      .sort(([a], [b]) => (b > a ? 1 : b < a ? -1 : 0))
      .map(([dayKey, { dateMs, activities: dayActivities }]) => {
        const streakCount = streakResult.dailyStreakCount.get(dateMs) ?? 0;
        const activityEntries = dayActivities
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((a) => {
            const at = activityTypeMap.get(a.activityTypeId);
            const isNegative = at?.isNegative ?? false;
            const triggeredBonuses = a.triggeredBonuses as
              | Array<{ description: string; bonusPoints: number }>
              | undefined;
            const unsignedBonusPoints = (triggeredBonuses ?? []).reduce(
              (sum, bonus) =>
                sum + (Number.isFinite(bonus.bonusPoints) ? bonus.bonusPoints : 0),
              0
            );
            const bonusPoints = isNegative ? -Math.abs(unsignedBonusPoints) : unsignedBonusPoints;
            const basePoints = a.pointsEarned - bonusPoints;

            return {
              id: a._id,
              activityTypeName: at?.name ?? "Unknown",
              isNegative,
              pointsEarned: a.pointsEarned,
              basePoints,
              bonusPoints,
              triggeredBonuses,
              notes: a.notes,
              metrics: a.metrics as Record<string, unknown> | undefined,
            };
          });
        const activityPoints = activityEntries.reduce(
          (sum, a) => sum + a.pointsEarned,
          0
        );
        const activityBasePoints = activityEntries.reduce(
          (sum, a) => sum + a.basePoints,
          0
        );
        const activityBonusPoints = activityEntries.reduce(
          (sum, a) => sum + a.bonusPoints,
          0
        );

        return {
          date: dayKey,
          streakBonus: streakCount,
          activityBasePoints,
          activityBonusPoints,
          activityPoints,
          dayTotal: activityPoints + streakCount,
          activities: activityEntries,
        };
      });

    const totalActivityPoints = challengeActivities.reduce(
      (sum, a) => sum + a.pointsEarned,
      0
    );
    const totalActivityBasePoints = days.reduce(
      (sum, day) => sum + day.activityBasePoints,
      0
    );
    const totalActivityBonusPoints = days.reduce(
      (sum, day) => sum + day.activityBonusPoints,
      0
    );
    const totalStreakBonus = streakResult.totalStreakBonus;

    return {
      user: { id: user._id, name: user.name, username: user.username },
      challenge: { id: challenge._id, name: challenge.name },
      totalPoints: participation.totalPoints,
      totalActivityPoints,
      totalActivityBasePoints,
      totalActivityBonusPoints,
      totalStreakBonus,
      streakMinPoints: challenge.streakMinPoints,
      days,
    };
  },
});
