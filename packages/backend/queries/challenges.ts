import { internalQuery, query } from "../_generated/server";
import { v } from "convex/values";
import type { Id, Doc } from "../_generated/dataModel";
import { coerceDateOnlyToString, dateOnlyToUtcMs } from "../lib/dateOnly";
import { notDeleted } from "../lib/activityFilters";
import { canUserViewChallenge, canViewChallenge } from "../lib/challengeAccess";
import { isCurrentUserChallengeAdmin } from "../lib/challengeAdmin";
import type { ObjectType } from "convex/values";
import type { QueryCtx } from "../_generated/server";

/**
 * Internal query to get challenge with activity types (for scripts/migrations)
 */
export const getByIdInternal = internalQuery({
  args: {
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    const challenge = await ctx.db.get(args.challengeId);
    if (!challenge) {
      return null;
    }

    const activityTypes = await ctx.db
      .query("activityTypes")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();

    return {
      ...challenge,
      activityTypes,
    };
  },
});

export const listAll = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("challenges").collect();
  },
});

export const getByName = internalQuery({
  args: {
    name: v.string(),
  },
  handler: async (ctx, args) => {
    const challenges = await ctx.db.query("challenges").collect();
    return challenges.find((challenge) => challenge.name === args.name) ?? null;
  },
});

/**
 * Get public challenges with participant counts
 */
export const listPublic = query({
  args: {
    limit: v.optional(v.number()),
    offset: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 20;
    const offset = args.offset ?? 0;

    // Fetch a bounded number of challenges instead of the entire table.
    // Take extra to compensate for private challenges being filtered out.
    const fetchLimit = (offset + limit) * 3 + 20;
    const challenges = await ctx.db
      .query("challenges")
      .order("desc")
      .take(fetchLimit);

    // Filter out private challenges
    const publicChallenges = challenges.filter(
      (c) => !c.visibility || c.visibility === "public"
    );

    // Sort by startDate descending (most recent first)
    publicChallenges.sort((a, b) => dateOnlyToUtcMs(b.startDate) - dateOnlyToUtcMs(a.startDate));

    // Get participant counts in parallel for the paginated slice
    const paginatedChallenges = publicChallenges.slice(offset, offset + limit);
    const challengesWithCounts = await Promise.all(
      paginatedChallenges.map(async (challenge) => {
        const participations = await ctx.db
          .query("userChallenges")
          .withIndex("challengeId", (q) => q.eq("challengeId", challenge._id))
          .collect();

        return {
          id: challenge._id,
          name: challenge.name,
          description: challenge.description,
          startDate: coerceDateOnlyToString(challenge.startDate),
          endDate: coerceDateOnlyToString(challenge.endDate),
          durationDays: challenge.durationDays,
          createdAt: challenge.createdAt,
          participantCount: participations.length,
        };
      }),
    );

    return challengesWithCounts;
  },
});

/**
 * The public challenge to promote: the one running on `today`, otherwise the
 * next to start. The caller passes the date so the result stays cacheable.
 */
export const getFeatured = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const challenges = await ctx.db.query("challenges").order("desc").take(50);

    const open = challenges
      .filter((c) => !c.visibility || c.visibility === "public")
      .map((c) => ({
        id: c._id,
        name: c.name,
        startDate: coerceDateOnlyToString(c.startDate),
        endDate: coerceDateOnlyToString(c.endDate),
        streakMinPoints: c.streakMinPoints,
      }))
      .filter((c) => c.endDate >= args.today)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));

    return open[0] ?? null;
  },
});

/**
 * Get challenges for the current user
 */
export const listForUser = internalQuery({
  args: {
    userId: v.id("users"),
    limit: v.optional(v.number()),
    offset: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 20;
    const offset = args.offset ?? 0;

    // Get challenges where user is creator or participant
    const userParticipations = await ctx.db
      .query("userChallenges")
      .withIndex("userId", (q) => q.eq("userId", args.userId))
      .collect();

    const challengeIds = new Set<Id<"challenges">>();

    // Add challenges where user is participant
    userParticipations.forEach((p) => {
      challengeIds.add(p.challengeId);
    });

    // Get challenges where user is creator
    const createdChallenges = await ctx.db
      .query("challenges")
      .withIndex("creatorId", (q) => q.eq("creatorId", args.userId))
      .collect();

    createdChallenges.forEach((c) => {
      challengeIds.add(c._id);
    });

    // Fetch all challenges
    const allChallenges = await Promise.all(
      Array.from(challengeIds).map((id) => ctx.db.get(id)),
    );

    const validChallenges = allChallenges.filter(
      (c): c is Doc<"challenges"> => c !== null,
    );

    // Sort by startDate descending
    validChallenges.sort((a, b) => dateOnlyToUtcMs(b.startDate) - dateOnlyToUtcMs(a.startDate));

    // Apply pagination
    const paginated = validChallenges.slice(offset, offset + limit);
    const userActivities = await ctx.db
      .query("activities")
      .withIndex("userId", (q) => q.eq("userId", args.userId))
      .filter(notDeleted)
      .collect();
    const pointsByChallenge = new Map<string, number>();
    for (const activity of userActivities) {
      const key = activity.challengeId as string;
      pointsByChallenge.set(
        key,
        (pointsByChallenge.get(key) ?? 0) + activity.pointsEarned
      );
    }

    // Get participation data
    const result = await Promise.all(
      paginated.map(async (challenge) => {
        const participation = userParticipations.find(
          (p) => p.challengeId === challenge._id,
        );

        return {
          ...challenge,
          id: challenge._id,
          startDate: coerceDateOnlyToString(challenge.startDate),
          endDate: coerceDateOnlyToString(challenge.endDate),
          isParticipant: Boolean(participation),
          participantStats: participation
            ? {
                totalPoints: pointsByChallenge.get(challenge._id as string) ?? 0,
                currentStreak: participation.currentStreak,
              }
            : null,
        };
      }),
    );

    return result;
  },
});

/**
 * Get a challenge by ID with participant count
 */
export const getByIdWithCount = query({
  args: {
    challengeId: v.string(),
  },
  handler: async (ctx, args) => {
    const challengeId = await ctx.db.normalizeId("challenges", args.challengeId);
    if (!challengeId) {
      return null;
    }

    const challenge = await ctx.db.get(challengeId);
    if (!challenge) {
      return null;
    }

    // Get participant count
    const participations = await ctx.db
      .query("userChallenges")
      .withIndex("challengeId", (q) => q.eq("challengeId", challengeId))
      .collect();

    // Members read the announcement on the dashboard; this page is public.
    const { announcement: _a, announcementUpdatedAt: _u, autoFlagRules: _r, ...shown } = challenge;
    return {
      ...shown,
      id: challenge._id,
      startDate: coerceDateOnlyToString(challenge.startDate),
      endDate: coerceDateOnlyToString(challenge.endDate),
      participantCount: participations.length,
    };
  },
});

/**
 * Get a challenge by ID with related data
 */
const getByIdArgs = {
  challengeId: v.id("challenges"),
};

async function readById(
  ctx: QueryCtx,
  args: ObjectType<typeof getByIdArgs>,
) {
  const challenge = await ctx.db.get(args.challengeId);
  if (!challenge) {
    return null;
  }

  // Get related data
  const [activityTypes, bonusRules, integrationMappings] = await Promise.all([
    ctx.db
      .query("activityTypes")
      .withIndex("challengeId", (q) =>
        q.eq("challengeId", args.challengeId),
      )
      .collect(),
    ctx.db
      .query("bonusRules")
      .withIndex("challengeId", (q) =>
        q.eq("challengeId", args.challengeId),
      )
      .collect(),
    ctx.db
      .query("integrationMappings")
      .withIndex("challengeId", (q) =>
        q.eq("challengeId", args.challengeId),
      )
      .collect(),
  ]);

  return {
    ...challenge,
    startDate: coerceDateOnlyToString(challenge.startDate),
    endDate: coerceDateOnlyToString(challenge.endDate),
    id: challenge._id,
    activityTypes,
    bonusRules,
    integrationMappings,
  };
}

export const getById = query({
  args: getByIdArgs,
  handler: async (ctx, args) => {
    if (!(await canViewChallenge(ctx, args.challengeId))) return null;
    return readById(ctx, args);
  },
});

/** For callers that have already checked access. */
export const getByIdWithRulesInternal = internalQuery({
  args: getByIdArgs,
  handler: readById,
});

/**
 * Challenge-wide numbers behind the dashboard sidebar, with nobody's name.
 * Only looks at the viewer for private challenges, so every open dashboard of a
 * public one shares a cached result. Each client
 * combines it with its own participation to work out rank and points.
 */
export const getDashboardSummary = query({
  args: { challengeId: v.id("challenges") },
  handler: async (ctx, args) => {
    const challenge = await ctx.db.get(args.challengeId);
    if (
      !challenge ||
      (challenge.visibility === "private" && !(await canViewChallenge(ctx, args.challengeId)))
    ) {
      return { pointTotals: [], latestActivityId: null };
    }

    const [participations, latestActivity] = await Promise.all([
      ctx.db
        .query("userChallenges")
        .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
        .collect(),
      ctx.db
        .query("activities")
        .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
        .filter(notDeleted)
        .order("desc")
        .first(),
    ]);

    return {
      pointTotals: participations
        .filter((p) => !p.leftAt)
        .map((p) => p.totalPoints)
        .sort((a, b) => b - a),
      latestActivityId: latestActivity?._id ?? null,
    };
  },
});

/**
 * Get challenge dashboard data
 */
export const getDashboardData = query({
  args: {
    challengeId: v.id("challenges"),
    userId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    if (!(await isCurrentUserChallengeAdmin(ctx, args.challengeId))) return null;

    const challenge = await ctx.db.get(args.challengeId);
    if (!challenge) {
      return null;
    }

    // Get participation (only if userId provided)
    let participation = null;
    if (args.userId) {
      const userId = args.userId;
      participation = await ctx.db
        .query("userChallenges")
        .withIndex("userChallengeUnique", (q) =>
          q.eq("userId", userId).eq("challengeId", args.challengeId),
        )
        .first();
    }

    // Get all participations for leaderboard, without people who left
    const allParticipations = await ctx.db
      .query("userChallenges")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();
    const activeParticipations = allParticipations.filter((p) => !p.leftAt);

    const scoredParticipations = activeParticipations.map((p) => ({
      ...p,
      computedTotalPoints: p.totalPoints,
    }));

    // Sort by computed totalPoints descending
    scoredParticipations.sort(
      (a, b) => b.computedTotalPoints - a.computedTotalPoints
    );

    // Get top 10 leaderboard with user data
    const leaderboard = await Promise.all(
      scoredParticipations.slice(0, 10).map(async (p) => {
        const user = await ctx.db.get(p.userId);
        if (!user) return null;

        return {
          participantId: p.userId,
          totalPoints: p.computedTotalPoints,
          currentStreak: p.currentStreak,
          user: {
            id: user._id,
            name: user.name,
            username: user.username,
            avatarUrl: user.avatarUrl,
          },
        };
      }),
    );

    const validLeaderboard = leaderboard.filter(
      (item): item is NonNullable<typeof item> => item !== null,
    );

    // Calculate user rank (only if participation exists)
    let userRank: number | null = null;
    const participationPoints = participation?.totalPoints ?? 0;
    if (participation) {
      const higherCount = scoredParticipations.filter(
        (p) => p.computedTotalPoints > participationPoints,
      ).length;
      userRank = higherCount + 1;
    }

    // Get latest activity efficiently (only fetch 1)
    const recentActivities = await ctx.db
      .query("activities")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .filter(notDeleted)
      .order("desc")
      .take(1);
    const latestActivity = recentActivities[0] ?? null;

    // Skip expensive activity count - just return 0 for now
    // TODO: Add denormalized activityCount field to challenge for accurate counts
    const totalActivities = 0;

    // Calculate totals
    const totalParticipants = activeParticipations.length;
    const totalPoints = scoredParticipations.reduce(
      (sum, p) => sum + p.computedTotalPoints,
      0,
    );

    return {
      challenge: {
        ...challenge,
        id: challenge._id,
        startDate: coerceDateOnlyToString(challenge.startDate),
        endDate: coerceDateOnlyToString(challenge.endDate),
      },
      participation: participation
        ? {
            ...participation,
            totalPoints: participationPoints,
          }
        : null,
      leaderboard: validLeaderboard,
      stats: {
        totalActivities,
        totalParticipants,
        totalPoints,
        userRank,
        userPoints: participationPoints,
        userStreak: participation?.currentStreak ?? 0,
      },
      latestActivityId: latestActivity?._id ?? null,
    };
  },
});

/**
 * Get challenge participants
 */
const getParticipantsArgs = {
  challengeId: v.id("challenges"),
  limit: v.optional(v.number()),
  offset: v.optional(v.number()),
};

async function readParticipants(
  ctx: QueryCtx,
  args: ObjectType<typeof getParticipantsArgs>,
) {
  const limit = args.limit ?? 20;
  const offset = args.offset ?? 0;

  const allParticipations = await ctx.db
    .query("userChallenges")
    .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
    .collect();
  const participations = allParticipations.filter((p) => !p.leftAt);
  // Sort by denormalized totalPoints descending
  participations.sort((a, b) => b.totalPoints - a.totalPoints);

  // Apply pagination
  const paginated = participations.slice(offset, offset + limit);

  const payments = await ctx.db
    .query("paymentRecords")
    .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
    .collect();

  // Get user data
  const result = await Promise.all(
    paginated.map(async (participation) => {
      const user = await ctx.db.get(participation.userId);
      if (!user) {
        return null;
      }

      // Someone can pay more than once, so compare everything paid and refunded.
      const paid = payments.filter((p) => p.userId === user._id && p.status === "completed");
      const refundedAmountInCents = paid.reduce(
        (sum, p) => sum + (p.refundedAmountInCents ?? 0),
        0,
      );

      return {
        user: {
          id: user._id,
          username: user.username,
          name: user.name,
          avatarUrl: user.avatarUrl,
        },
        stats: {
          totalPoints: participation.totalPoints,
          currentStreak: participation.currentStreak,
          modifierFactor: participation.modifierFactor,
        },
        refund: refundedAmountInCents
          ? {
              amountInCents: paid.reduce((sum, p) => sum + p.amountInCents, 0),
              refundedAmountInCents,
              currency: paid[0].currency,
            }
          : null,
        role: participation.role ?? "member",
        paymentStatus: participation.paymentStatus,
      };
    }),
  );

  return result.filter((item): item is NonNullable<typeof item> => item !== null);
}

export const getParticipants = query({
  args: getParticipantsArgs,
  handler: async (ctx, args) => {
    if (!(await isCurrentUserChallengeAdmin(ctx, args.challengeId))) return [];
    return readParticipants(ctx, args);
  },
});

/** For callers that have already checked access. */
export const getParticipantsInternal = internalQuery({
  args: getParticipantsArgs,
  handler: readParticipants,
});

/** Membership check for the HTTP API, which knows its user from an API key. */
export const canUserView = internalQuery({
  args: { userId: v.id("users"), challengeId: v.id("challenges") },
  handler: async (ctx, args) =>
    canUserViewChallenge(ctx, await ctx.db.get(args.userId), args.challengeId),
});
