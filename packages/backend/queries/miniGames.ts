import { internalQuery, query } from "../_generated/server";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { notDeleted, isUserLoggedActivity, isPrEligibleKind } from "../lib/activityFilters";
import { formatDateOnlyFromUtcMs } from "../lib/dateOnly";
import {
  getLeaderboard,
  getPointsInPeriod,
  previewPartnerWeekStart,
  previewHuntWeekStart,
  previewPrWeekStart,
  previewPartnerWeekEnd,
  previewHuntWeekEnd,
  previewPrWeekEnd,
} from "../lib/miniGameCalculations";
import { isPaymentRequired } from "../lib/payments";
import { canViewChallenge } from "../lib/challengeAccess";
import { isCurrentUserChallengeAdmin, requireChallengeAdmin } from "../lib/challengeAdmin";
import type { ObjectType } from "convex/values";
import type { QueryCtx } from "../_generated/server";

/**
 * List all mini-games for a challenge
 */
const listArgs = {
  challengeId: v.id("challenges"),
};

async function readList(
  ctx: QueryCtx,
  args: ObjectType<typeof listArgs>,
) {
  const miniGames = await ctx.db
    .query("miniGames")
    .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
    .collect();

  // Sort by startsAt descending (most recent first)
  miniGames.sort((a, b) => b.startsAt - a.startsAt);

  // Get participant counts
  const result = await Promise.all(
    miniGames.map(async (game) => {
      const participants = await ctx.db
        .query("miniGameParticipants")
        .withIndex("miniGameId", (q) => q.eq("miniGameId", game._id))
        .collect();

      return {
        ...game,
        id: game._id,
        participantCount: participants.length,
      };
    }),
  );

  return result;
}

export const list = query({
  args: listArgs,
  handler: async (ctx, args) => {
    if (!(await isCurrentUserChallengeAdmin(ctx, args.challengeId))) return [];
    return readList(ctx, args);
  },
});

/** For callers that have already checked access. */
export const listInternal = internalQuery({
  args: listArgs,
  handler: readList,
});

/**
 * Get a mini-game by ID with all participants
 */
const getByIdArgs = {
  miniGameId: v.id("miniGames"),
};

async function readById(
  ctx: QueryCtx,
  args: ObjectType<typeof getByIdArgs>,
) {
  const miniGame = await ctx.db.get(args.miniGameId);
  if (!miniGame) {
    return null;
  }

  // Get all participants with user data
  const participants = await ctx.db
    .query("miniGameParticipants")
    .withIndex("miniGameId", (q) => q.eq("miniGameId", args.miniGameId))
    .collect();

  const participantsWithUsers = await Promise.all(
    participants.map(async (participant) => {
      const [user, userChallenge] = await Promise.all([
        ctx.db.get(participant.userId),
        ctx.db
          .query("userChallenges")
          .withIndex("userChallengeUnique", (q) =>
            q.eq("userId", participant.userId).eq("challengeId", miniGame.challengeId)
          )
          .first(),
      ]);

      // Get partner/prey/hunter user data if applicable
      let partnerUser = null;
      let preyUser = null;
      let hunterUser = null;

      if (participant.partnerUserId) {
        partnerUser = await ctx.db.get(participant.partnerUserId);
      }
      if (participant.preyUserId) {
        preyUser = await ctx.db.get(participant.preyUserId);
      }
      if (participant.hunterUserId) {
        hunterUser = await ctx.db.get(participant.hunterUserId);
      }

      return {
        ...participant,
        id: participant._id,
        currentPoints: userChallenge?.totalPoints ?? participant.initialState?.points ?? 0,
        user: user
          ? {
              id: user._id,
              username: user.username,
              name: user.name,
              avatarUrl: user.avatarUrl,
            }
          : null,
        partnerUser: partnerUser
          ? {
              id: partnerUser._id,
              username: partnerUser.username,
              name: partnerUser.name,
              avatarUrl: partnerUser.avatarUrl,
            }
          : null,
        preyUser: preyUser
          ? {
              id: preyUser._id,
              username: preyUser.username,
              name: preyUser.name,
              avatarUrl: preyUser.avatarUrl,
            }
          : null,
        hunterUser: hunterUser
          ? {
              id: hunterUser._id,
              username: hunterUser.username,
              name: hunterUser.name,
              avatarUrl: hunterUser.avatarUrl,
            }
          : null,
      };
    }),
  );

  // Sort participants by initial rank
  participantsWithUsers.sort((a, b) => {
    const rankA = (a.initialState as { rank?: number })?.rank ?? 999;
    const rankB = (b.initialState as { rank?: number })?.rank ?? 999;
    return rankA - rankB;
  });

  return {
    ...miniGame,
    id: miniGame._id,
    participants: participantsWithUsers.filter((p) => p.user !== null),
  };
}

export const getById = query({
  args: getByIdArgs,
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.miniGameId);
    if (!game || !(await isCurrentUserChallengeAdmin(ctx, game.challengeId))) return null;
    return readById(ctx, args);
  },
});

/** For callers that have already checked access. */
export const getByIdInternal = internalQuery({
  args: getByIdArgs,
  handler: readById,
});

/**
 * Get active mini-games for a challenge
 */
export const getActive = query({
  args: {
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    if (!(await canViewChallenge(ctx, args.challengeId))) return [];

    const miniGames = await ctx.db
      .query("miniGames")
      .withIndex("challengeStatus", (q) =>
        q.eq("challengeId", args.challengeId).eq("status", "active"),
      )
      .collect();

    return miniGames.map((game) => ({
      ...game,
      id: game._id,
    }));
  },
});

/**
 * Get user's mini-game status for active games in a challenge
 * Returns the user's participation data for each active mini-game
 */
export const getUserStatus = query({
  args: {
    challengeId: v.id("challenges"),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    if (!(await canViewChallenge(ctx, args.challengeId))) return [];

    // Helper to get a user's points from denormalized userChallenges
    const getUserPoints = async (userId: Id<"users">) => {
      const uc = await ctx.db
        .query("userChallenges")
        .withIndex("userChallengeUnique", (q) =>
          q.eq("userId", userId).eq("challengeId", args.challengeId)
        )
        .first();
      return uc?.totalPoints ?? 0;
    };

    // Get active mini-games
    const activeMiniGames = await ctx.db
      .query("miniGames")
      .withIndex("challengeStatus", (q) =>
        q.eq("challengeId", args.challengeId).eq("status", "active"),
      )
      .collect();

    if (activeMiniGames.length === 0) {
      return [];
    }

    // Get user's participation in each active game
    const result = await Promise.all(
      activeMiniGames.map(async (game) => {
        const participation = await ctx.db
          .query("miniGameParticipants")
          .withIndex("miniGameUser", (q) =>
            q.eq("miniGameId", game._id).eq("userId", args.userId),
          )
          .first();

        if (!participation) {
          return null;
        }

        // Get related user data based on game type
        let partnerUser = null;
        let preyUser = null;
        let hunterUser = null;
        let partnerCurrentPoints = null;
        let preyCurrentPoints = null;
        let hunterCurrentPoints = null;
        let userCurrentPoints = null;

        // Get current leaderboard positions for live updates
        userCurrentPoints = await getUserPoints(args.userId);

        if (participation.partnerUserId) {
          partnerUser = await ctx.db.get(participation.partnerUserId);
          partnerCurrentPoints = await getUserPoints(participation.partnerUserId);
        }

        if (participation.preyUserId) {
          preyUser = await ctx.db.get(participation.preyUserId);
          preyCurrentPoints = await getUserPoints(participation.preyUserId);
        }

        if (participation.hunterUserId) {
          hunterUser = await ctx.db.get(participation.hunterUserId);
          hunterCurrentPoints = await getUserPoints(participation.hunterUserId);
        }

        // Calculate current week max for PR week
        // Only count PR-eligible activities (excludes bonus like mindfulness)
        let currentWeekMax = 0;
        if (game.type === "pr_week") {
          const activities = await ctx.db
            .query("activities")
            .withIndex("by_user_challenge_date", (q) =>
              q.eq("userId", args.userId).eq("challengeId", args.challengeId),
            )
            .filter(notDeleted)
            .collect();

          // Load activity types to filter by kind
          const typeIds = new Set(activities.map((a) => a.activityTypeId));
          const typeMap = new Map(
            await Promise.all(
              [...typeIds].map(async (id) => [id, await ctx.db.get(id)] as const),
            ),
          );

          // Group by day and find max within game period
          const dailyPoints: Record<string, number> = {};
          for (const activity of activities) {
            if (activity.loggedDate < game.startsAt || activity.loggedDate > game.endsAt)
              continue;
            if (!isUserLoggedActivity(activity)) continue;
            if (!isPrEligibleKind(typeMap.get(activity.activityTypeId)?.kind))
              continue;
            const dateStr = formatDateOnlyFromUtcMs(activity.loggedDate);
            dailyPoints[dateStr] = (dailyPoints[dateStr] || 0) + activity.pointsEarned;
          }
          const values = Object.values(dailyPoints);
          currentWeekMax = values.length > 0 ? Math.max(...values) : 0;
        }

        // Get partner's points earned during game period for partner week
        // Use loggedDate-based calculation (same as end-game scoring) so the
        // live sidebar preview stays accurate even when the game was started
        // after its configured startsAt date.
        let partnerPeriodPoints = 0;
        if (game.type === "partner_week" && participation.partnerUserId) {
          partnerPeriodPoints = await getPointsInPeriod(
            ctx,
            participation.partnerUserId,
            args.challengeId,
            game.startsAt,
            game.endsAt,
          );
        }

        return {
          miniGame: {
            id: game._id,
            type: game.type,
            name: game.name,
            startsAt: game.startsAt,
            endsAt: game.endsAt,
            config: game.config,
          },
          participation: {
            id: participation._id,
            initialState: participation.initialState,
            partnerUser: partnerUser
              ? {
                  id: partnerUser._id,
                  username: partnerUser.username,
                  name: partnerUser.name,
                  avatarUrl: partnerUser.avatarUrl,
                }
              : null,
            preyUser: preyUser
              ? {
                  id: preyUser._id,
                  username: preyUser.username,
                  name: preyUser.name,
                  avatarUrl: preyUser.avatarUrl,
                }
              : null,
            hunterUser: hunterUser
              ? {
                  id: hunterUser._id,
                  username: hunterUser.username,
                  name: hunterUser.name,
                  avatarUrl: hunterUser.avatarUrl,
                }
              : null,
          },
          liveData: {
            userCurrentPoints,
            partnerCurrentPoints,
            partnerPeriodPoints,
            preyCurrentPoints,
            hunterCurrentPoints,
            currentWeekMax,
          },
        };
      }),
    );

    return result.filter(
      (item): item is NonNullable<typeof item> => item !== null,
    );
  },
});

/**
 * Get user's mini-game history for a challenge (all games they participated in)
 * Includes active and completed games with outcomes
 */
export const getUserHistory = query({
  args: {
    challengeId: v.id("challenges"),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    if (!(await canViewChallenge(ctx, args.challengeId))) return [];

    // Get all mini-games for this challenge
    const allMiniGames = await ctx.db
      .query("miniGames")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .collect();

    // Filter to games that are active or completed (not draft/calculating)
    const relevantGames = allMiniGames.filter(
      (g) => g.status === "active" || g.status === "completed"
    );

    if (relevantGames.length === 0) {
      return [];
    }

    // Get user's participation in each game
    const result = await Promise.all(
      relevantGames.map(async (game) => {
        const participation = await ctx.db
          .query("miniGameParticipants")
          .withIndex("miniGameUser", (q) =>
            q.eq("miniGameId", game._id).eq("userId", args.userId),
          )
          .first();

        if (!participation) {
          return null;
        }

        // Get related user data
        let partnerUser = null;
        let preyUser = null;
        let hunterUser = null;

        if (participation.partnerUserId) {
          const user = await ctx.db.get(participation.partnerUserId);
          partnerUser = user
            ? {
                id: user._id,
                username: user.username,
                name: user.name,
                avatarUrl: user.avatarUrl,
              }
            : null;
        }

        if (participation.preyUserId) {
          const user = await ctx.db.get(participation.preyUserId);
          preyUser = user
            ? {
                id: user._id,
                username: user.username,
                name: user.name,
                avatarUrl: user.avatarUrl,
              }
            : null;
        }

        if (participation.hunterUserId) {
          const user = await ctx.db.get(participation.hunterUserId);
          hunterUser = user
            ? {
                id: user._id,
                username: user.username,
                name: user.name,
                avatarUrl: user.avatarUrl,
              }
            : null;
        }

        return {
          miniGame: {
            id: game._id,
            type: game.type,
            name: game.name,
            status: game.status,
            startsAt: game.startsAt,
            endsAt: game.endsAt,
            config: game.config,
          },
          participation: {
            id: participation._id,
            initialState: participation.initialState,
            finalState: participation.finalState,
            bonusPoints: participation.bonusPoints,
            outcome: participation.outcome,
            partnerUser,
            preyUser,
            hunterUser,
          },
        };
      }),
    );

    // Filter out nulls and sort by game start date (most recent first)
    return result
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => b.miniGame.startsAt - a.miniGame.startsAt);
  },
});

/**
 * Preview what partner/prey/hunter assignments would look like if the game
 * were started right now. Read-only — does not write any data.
 *
 * The preview uses the same leaderboard-sorting and assignment logic as the
 * real `start` mutation so the result is guaranteed to match (assuming no
 * leaderboard changes between preview and commit).
 */
const previewStartArgs = {
  miniGameId: v.id("miniGames"),
};

async function readPreviewStart(
  ctx: QueryCtx,
  args: ObjectType<typeof previewStartArgs>,
) {
  const miniGame = await ctx.db.get(args.miniGameId);
  if (!miniGame) {
    throw new Error("Mini-game not found");
  }

  if (miniGame.status !== "draft") {
    throw new Error("Can only preview start for draft mini-games");
  }

  const fullLeaderboard = await getLeaderboard(ctx, miniGame.challengeId);

  if (fullLeaderboard.length === 0) {
    throw new Error("No participants in challenge");
  }

  // Check if payment is required and filter accordingly (matching start mutation logic)
  const paymentConfig = await ctx.db
    .query("challengePaymentConfig")
    .withIndex("challengeId", (q) =>
      q.eq("challengeId", miniGame.challengeId),
    )
    .first();

  let leaderboard = fullLeaderboard;
  let excludedUsers: {
    user: { name?: string; username?: string } | null;
    totalPoints: number;
  }[] = [];

  if (isPaymentRequired(paymentConfig)) {
    const allParticipations = await ctx.db
      .query("userChallenges")
      .withIndex("challengeId", (q) =>
        q.eq("challengeId", miniGame.challengeId),
      )
      .collect();

    const unpaidUserIds = new Set(
      allParticipations
        .filter((p) => !p.leftAt && p.paymentStatus !== "paid")
        .map((p) => p.userId),
    );

    leaderboard = fullLeaderboard.filter(
      (entry) => !unpaidUserIds.has(entry.userId),
    );

    // Build excluded user list with details
    const excluded = fullLeaderboard.filter((entry) =>
      unpaidUserIds.has(entry.userId),
    );
    excludedUsers = await Promise.all(
      excluded.map(async (entry) => {
        const user = await ctx.db.get(entry.userId);
        return {
          user: user
            ? { name: user.name, username: user.username }
            : null,
          totalPoints: entry.totalPoints,
        };
      }),
    );
  }

  const base = {
    gameId: miniGame._id,
    gameName: miniGame.name,
    config: miniGame.config,
    participantCount: leaderboard.length,
    excludedUsers,
  };

  if (miniGame.type === "partner_week") {
    const assignments = await previewPartnerWeekStart(ctx, leaderboard);
    return { ...base, type: "partner_week" as const, assignments };
  } else if (miniGame.type === "hunt_week") {
    const assignments = await previewHuntWeekStart(ctx, leaderboard);
    return { ...base, type: "hunt_week" as const, assignments };
  } else {
    // pr_week
    const assignments = await previewPrWeekStart(
      ctx,
      miniGame.challengeId,
      leaderboard,
      miniGame.startsAt,
    );
    return { ...base, type: "pr_week" as const, assignments };
  }
}

export const previewStart = query({
  args: previewStartArgs,
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.miniGameId);
    if (!game) throw new Error("Mini-game not found");
    await requireChallengeAdmin(ctx, game.challengeId);
    return readPreviewStart(ctx, args);
  },
});

/** For callers that have already checked access. */
export const previewStartInternal = internalQuery({
  args: previewStartArgs,
  handler: readPreviewStart,
});

/**
 * Preview what scores/outcomes would look like if the game were ended right
 * now. Read-only — does not write any data or award any points.
 *
 * The preview uses the same calculation logic as the real `end` mutation so
 * the result is guaranteed to match (assuming no activity changes between
 * preview and commit).
 */
const previewEndArgs = {
  miniGameId: v.id("miniGames"),
};

async function readPreviewEnd(
  ctx: QueryCtx,
  args: ObjectType<typeof previewEndArgs>,
) {
  const miniGame = await ctx.db.get(args.miniGameId);
  if (!miniGame) {
    throw new Error("Mini-game not found");
  }

  if (miniGame.status !== "active") {
    throw new Error("Can only preview end for active mini-games");
  }

  const participants = await ctx.db
    .query("miniGameParticipants")
    .withIndex("miniGameId", (q: any) => q.eq("miniGameId", args.miniGameId))
    .collect();

  if (miniGame.type === "partner_week") {
    const { outcomes, totalBonusPoints } = await previewPartnerWeekEnd(
      ctx,
      miniGame.challengeId,
      miniGame.startsAt,
      miniGame.endsAt,
      miniGame.config,
      participants,
    );
    return {
      type: "partner_week" as const,
      gameId: miniGame._id,
      gameName: miniGame.name,
      config: miniGame.config,
      participantCount: participants.length,
      totalBonusPoints,
      outcomes,
    };
  } else if (miniGame.type === "hunt_week") {
    const { outcomes, totalBonusPoints } = await previewHuntWeekEnd(
      ctx,
      miniGame.challengeId,
      miniGame.startsAt,
      miniGame.endsAt,
      miniGame.config,
      participants,
    );
    return {
      type: "hunt_week" as const,
      gameId: miniGame._id,
      gameName: miniGame.name,
      config: miniGame.config,
      participantCount: participants.length,
      totalBonusPoints,
      outcomes,
    };
  } else {
    // pr_week
    const { outcomes, totalBonusPoints } = await previewPrWeekEnd(
      ctx,
      miniGame.challengeId,
      miniGame.startsAt,
      miniGame.endsAt,
      miniGame.config,
      participants,
    );
    return {
      type: "pr_week" as const,
      gameId: miniGame._id,
      gameName: miniGame.name,
      config: miniGame.config,
      participantCount: participants.length,
      totalBonusPoints,
      outcomes,
    };
  }
}

export const previewEnd = query({
  args: previewEndArgs,
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.miniGameId);
    if (!game) throw new Error("Mini-game not found");
    await requireChallengeAdmin(ctx, game.challengeId);
    return readPreviewEnd(ctx, args);
  },
});

/** For callers that have already checked access. */
export const previewEndInternal = internalQuery({
  args: previewEndArgs,
  handler: readPreviewEnd,
});
