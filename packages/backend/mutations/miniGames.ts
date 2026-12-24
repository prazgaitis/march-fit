import { mutation, internalMutation, type MutationCtx } from "../_generated/server";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { requireCurrentUser } from "../lib/ids";
import { dateOnlyToUtcMs, formatDateOnlyFromUtcMs } from "../lib/dateOnly";
import { deleteActivity, insertActivity } from "../lib/activityWrites";
import { notDeleted } from "../lib/activityFilters";
import { isPaymentRequired } from "../lib/payments";
import { calculateHuntWeekOutcomes as calculateSharedHuntWeekOutcomes } from "../lib/miniGameCalculations";

// Helper to check if user is challenge admin
async function requireChallengeAdmin(
  ctx: { db: any; auth: any },
  challengeId: Id<"challenges">,
) {
  const user = await requireCurrentUser(ctx as any);

  const challenge = await ctx.db.get(challengeId);
  if (!challenge) {
    throw new Error("Challenge not found");
  }

  // Check if global admin or challenge creator
  const isGlobalAdmin = user.role === "admin";
  const isCreator = challenge.creatorId === user._id;

  // Check challenge-specific admin role
  const participation = await ctx.db
    .query("userChallenges")
    .withIndex("userChallengeUnique", (q: any) =>
      q.eq("userId", user._id).eq("challengeId", challengeId),
    )
    .first();
  const isChallengeAdmin = participation?.role === "admin";

  if (!isGlobalAdmin && !isCreator && !isChallengeAdmin) {
    throw new Error("Not authorized - challenge admin required");
  }

  return { user, challenge };
}

/**
 * Internal: create a mini-game without auth (for setup scripts).
 */
export const createInternal = internalMutation({
  args: {
    challengeId: v.id("challenges"),
    type: v.union(
      v.literal("partner_week"),
      v.literal("hunt_week"),
      v.literal("pr_week"),
    ),
    name: v.string(),
    startsAt: v.number(),
    endsAt: v.number(),
    config: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    return await ctx.db.insert("miniGames", {
      challengeId: args.challengeId,
      type: args.type,
      name: args.name,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      status: "draft",
      config: args.config ?? getDefaultConfig(args.type),
      createdAt: now,
      updatedAt: now,
    });
  },
});

/**
 * Create a new mini-game (draft status)
 */
export const create = mutation({
  args: {
    challengeId: v.id("challenges"),
    type: v.union(
      v.literal("partner_week"),
      v.literal("hunt_week"),
      v.literal("pr_week"),
    ),
    name: v.string(),
    startsAt: v.number(),
    endsAt: v.number(),
    config: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const { challenge } = await requireChallengeAdmin(ctx, args.challengeId);

    // Validate dates
    if (args.startsAt >= args.endsAt) {
      throw new Error("Start date must be before end date");
    }

    if (args.endsAt > dateOnlyToUtcMs(challenge.endDate)) {
      throw new Error("Mini-game cannot extend past challenge end date");
    }

    const now = Date.now();

    const miniGameId = await ctx.db.insert("miniGames", {
      challengeId: args.challengeId,
      type: args.type,
      name: args.name,
      startsAt: args.startsAt,
      endsAt: args.endsAt,
      status: "draft",
      config: args.config ?? getDefaultConfig(args.type),
      createdAt: now,
      updatedAt: now,
    });

    return { miniGameId };
  },
});

/**
 * Update a mini-game. Draft games allow full edits.
 * Active games only allow endsAt changes (pairings are already locked).
 */
export const update = mutation({
  args: {
    miniGameId: v.id("miniGames"),
    name: v.optional(v.string()),
    startsAt: v.optional(v.number()),
    endsAt: v.optional(v.number()),
    config: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const miniGame = await ctx.db.get(args.miniGameId);
    if (!miniGame) {
      throw new Error("Mini-game not found");
    }

    if (miniGame.status !== "draft" && miniGame.status !== "active") {
      throw new Error("Can only edit draft or active mini-games");
    }

    if (miniGame.status === "active") {
      if (args.startsAt !== undefined) {
        throw new Error("Cannot change start date of an active mini-game");
      }
      if (args.name !== undefined || args.config !== undefined) {
        throw new Error("Can only change end date of an active mini-game");
      }
    }

    await requireChallengeAdmin(ctx, miniGame.challengeId);

    const challenge = await ctx.db.get(miniGame.challengeId);
    if (!challenge) {
      throw new Error("Challenge not found");
    }

    const startsAt = args.startsAt ?? miniGame.startsAt;
    const endsAt = args.endsAt ?? miniGame.endsAt;

    // Validate dates
    if (startsAt >= endsAt) {
      throw new Error("Start date must be before end date");
    }

    if (endsAt > dateOnlyToUtcMs(challenge.endDate)) {
      throw new Error("Mini-game cannot extend past challenge end date");
    }

    const updates: Record<string, unknown> = {
      updatedAt: Date.now(),
    };

    if (args.name !== undefined) updates.name = args.name;
    if (args.startsAt !== undefined) updates.startsAt = args.startsAt;
    if (args.endsAt !== undefined) updates.endsAt = args.endsAt;
    if (args.config !== undefined) updates.config = args.config;

    await ctx.db.patch(args.miniGameId, updates);

    return { success: true };
  },
});

/**
 * Delete a draft mini-game
 */
export const remove = mutation({
  args: {
    miniGameId: v.id("miniGames"),
  },
  handler: async (ctx, args) => {
    const miniGame = await ctx.db.get(args.miniGameId);
    if (!miniGame) {
      throw new Error("Mini-game not found");
    }

    if (miniGame.status !== "draft") {
      throw new Error("Can only delete draft mini-games");
    }

    await requireChallengeAdmin(ctx, miniGame.challengeId);

    await ctx.db.delete(args.miniGameId);

    return { success: true };
  },
});

/**
 * Start a mini-game - captures initial state and creates participant records
 */
export const start = mutation({
  args: {
    miniGameId: v.id("miniGames"),
  },
  handler: async (ctx, args) => {
    const miniGame = await ctx.db.get(args.miniGameId);
    if (!miniGame) {
      throw new Error("Mini-game not found");
    }

    if (miniGame.status !== "draft") {
      throw new Error("Can only start draft mini-games");
    }

    await requireChallengeAdmin(ctx, miniGame.challengeId);

    // Get all participants sorted by points (leaderboard)
    const allParticipations = await ctx.db
      .query("userChallenges")
      .withIndex("challengeId", (q: any) =>
        q.eq("challengeId", miniGame.challengeId),
      )
      .collect();

    // Exclude users who left and unpaid users if challenge requires payment
    const activeParticipations = allParticipations.filter(
      (p: { leftAt?: number }) => !p.leftAt,
    );

    const paymentConfig = await ctx.db
      .query("challengePaymentConfig")
      .withIndex("challengeId", (q: any) =>
        q.eq("challengeId", miniGame.challengeId),
      )
      .first();

    const participations = isPaymentRequired(paymentConfig)
      ? activeParticipations.filter(
          (p: { paymentStatus: string }) => p.paymentStatus === "paid",
        )
      : activeParticipations;

    if (participations.length === 0) {
      throw new Error("No eligible participants in challenge");
    }

    // Sort by totalPoints descending
    participations.sort(
      (a: { totalPoints: number }, b: { totalPoints: number }) =>
        b.totalPoints - a.totalPoints,
    );

    const now = Date.now();

    // Create participant records based on game type
    if (miniGame.type === "partner_week") {
      await createPartnerWeekParticipants(ctx, args.miniGameId, participations, now);
    } else if (miniGame.type === "hunt_week") {
      await createHuntWeekParticipants(ctx, args.miniGameId, participations, now);
    } else if (miniGame.type === "pr_week") {
      await createPrWeekParticipants(
        ctx,
        args.miniGameId,
        miniGame.challengeId,
        participations,
        miniGame.startsAt,
        now,
      );
    }

    // Update game status
    await ctx.db.patch(args.miniGameId, {
      status: "active",
      updatedAt: now,
    });

    return { success: true };
  },
});

/**
 * End a mini-game - calculates outcomes and awards bonuses
 */
export const end = mutation({
  args: {
    miniGameId: v.id("miniGames"),
  },
  handler: async (ctx, args) => {
    const miniGame = await ctx.db.get(args.miniGameId);
    if (!miniGame) {
      throw new Error("Mini-game not found");
    }

    if (miniGame.status !== "active") {
      throw new Error("Can only end active mini-games");
    }

    await requireChallengeAdmin(ctx, miniGame.challengeId);

    // Set status to calculating
    await ctx.db.patch(args.miniGameId, {
      status: "calculating",
      updatedAt: Date.now(),
    });

    // Get all participants
    const participants = await ctx.db
      .query("miniGameParticipants")
      .withIndex("miniGameId", (q: any) => q.eq("miniGameId", args.miniGameId))
      .collect();

    const now = Date.now();

    // Calculate outcomes based on game type
    if (miniGame.type === "partner_week") {
      await calculatePartnerWeekOutcomes(
        ctx,
        miniGame,
        participants,
        now,
      );
    } else if (miniGame.type === "hunt_week") {
      await calculateHuntWeekOutcomes(ctx, miniGame, participants, now);
    } else if (miniGame.type === "pr_week") {
      await calculatePrWeekOutcomes(ctx, miniGame, participants, now);
    }

    // Update game status to completed
    await ctx.db.patch(args.miniGameId, {
      status: "completed",
      updatedAt: Date.now(),
    });

    return { success: true };
  },
});

/**
 * Revoke awards from a completed mini-game and move it back to active.
 * This removes bonus activities, reverses awarded points, and clears outcomes
 * so admins can re-run the game after fixing configuration or underlying data.
 */
export const revokeAwards = mutation({
  args: {
    miniGameId: v.id("miniGames"),
  },
  handler: async (ctx, args) => {
    const miniGame = await ctx.db.get(args.miniGameId);
    if (!miniGame) {
      throw new Error("Mini-game not found");
    }

    if (miniGame.status !== "completed") {
      throw new Error("Can only revoke awards for completed mini-games");
    }

    await requireChallengeAdmin(ctx, miniGame.challengeId);

    const participants = await ctx.db
      .query("miniGameParticipants")
      .withIndex("miniGameId", (q: any) => q.eq("miniGameId", args.miniGameId))
      .collect();

    const now = Date.now();
    let revoked = 0;

    for (const participant of participants) {
      if (participant.bonusActivityId) {
        const bonusActivity = await ctx.db.get(participant.bonusActivityId);

        if (bonusActivity && !bonusActivity.deletedAt) {
          const userChallenge = await ctx.db
            .query("userChallenges")
            .withIndex("userChallengeUnique", (q: any) =>
              q.eq("userId", participant.userId).eq("challengeId", miniGame.challengeId),
            )
            .first();

          if (userChallenge) {
            await ctx.db.patch(userChallenge._id, {
              totalPoints: userChallenge.totalPoints - bonusActivity.pointsEarned,
              updatedAt: now,
            });
          }

          await deleteActivity(ctx, bonusActivity._id);
          revoked++;
        }
      }

      await ctx.db.patch(participant._id, {
        finalState: undefined,
        bonusPoints: undefined,
        outcome: undefined,
        bonusActivityId: undefined,
      });
    }

    await ctx.db.patch(args.miniGameId, {
      status: "active",
      updatedAt: now,
    });

    return { revoked };
  },
});

/**
 * Cancel an active mini-game without awarding points.
 * Deletes all participant records and the game itself.
 */
export const cancel = mutation({
  args: {
    miniGameId: v.id("miniGames"),
  },
  handler: async (ctx, args) => {
    const miniGame = await ctx.db.get(args.miniGameId);
    if (!miniGame) {
      throw new Error("Mini-game not found");
    }

    if (miniGame.status !== "active") {
      throw new Error("Can only cancel active mini-games");
    }

    await requireChallengeAdmin(ctx, miniGame.challengeId);

    // Delete all participant records
    const participants = await ctx.db
      .query("miniGameParticipants")
      .withIndex("miniGameId", (q: any) => q.eq("miniGameId", args.miniGameId))
      .collect();

    for (const participant of participants) {
      await ctx.db.delete(participant._id);
    }

    // Delete the game itself
    await ctx.db.delete(args.miniGameId);

    return { success: true };
  },
});

// ============================================
// Helper functions for game initialization
// ============================================

function getDefaultConfig(type: "partner_week" | "hunt_week" | "pr_week") {
  switch (type) {
    case "partner_week":
      return { bonusPercentage: 10 };
    case "hunt_week":
      return { catchBonus: 75, caughtPenalty: 25 };
    case "pr_week":
      return { prBonus: 100 };
  }
}

type Participation = {
  _id: Id<"userChallenges">;
  userId: Id<"users">;
  totalPoints: number;
};

async function createPartnerWeekParticipants(
  ctx: { db: any },
  miniGameId: Id<"miniGames">,
  participations: Participation[],
  now: number,
) {
  const n = participations.length;

  for (let i = 0; i < n; i++) {
    const participation = participations[i];
    // Pair: rank 1 with rank n, rank 2 with rank n-1, etc.
    // For odd number, middle person pairs with themselves
    const partnerIndex = n - 1 - i;
    const partner = participations[partnerIndex];

    await ctx.db.insert("miniGameParticipants", {
      miniGameId,
      userId: participation.userId,
      initialState: {
        rank: i + 1,
        points: participation.totalPoints,
      },
      partnerUserId: partner.userId,
      createdAt: now,
    });
  }
}

async function createHuntWeekParticipants(
  ctx: { db: any },
  miniGameId: Id<"miniGames">,
  participations: Participation[],
  now: number,
) {
  const n = participations.length;

  for (let i = 0; i < n; i++) {
    const participation = participations[i];

    // Prey is the person above (lower index = higher rank)
    // First place (i=0) has no prey
    const preyUserId = i > 0 ? participations[i - 1].userId : undefined;

    // Hunter is the person below (higher index = lower rank)
    // Last place has no hunter
    const hunterUserId = i < n - 1 ? participations[i + 1].userId : undefined;

    await ctx.db.insert("miniGameParticipants", {
      miniGameId,
      userId: participation.userId,
      initialState: {
        rank: i + 1,
        points: participation.totalPoints,
      },
      preyUserId,
      hunterUserId,
      createdAt: now,
    });
  }
}

async function createPrWeekParticipants(
  ctx: { db: any },
  miniGameId: Id<"miniGames">,
  challengeId: Id<"challenges">,
  participations: Participation[],
  gameStartsAt: number,
  now: number,
) {
  for (let i = 0; i < participations.length; i++) {
    const participation = participations[i];

    // Calculate max daily points before game start
    const dailyPr = await calculateMaxDailyPoints(
      ctx,
      participation.userId,
      challengeId,
      gameStartsAt,
    );

    await ctx.db.insert("miniGameParticipants", {
      miniGameId,
      userId: participation.userId,
      initialState: {
        rank: i + 1,
        points: participation.totalPoints,
        dailyPr,
      },
      createdAt: now,
    });
  }
}

async function calculateMaxDailyPoints(
  ctx: { db: any },
  userId: Id<"users">,
  challengeId: Id<"challenges">,
  beforeDate: number,
): Promise<number> {
  // Get all activities for user in challenge before the date
  const activities = await ctx.db
    .query("activities")
    .withIndex("by_user_challenge_date", (q: any) =>
      q.eq("userId", userId).eq("challengeId", challengeId),
    )
    .filter(notDeleted)
    .collect();

  // Filter to activities before game start and group by day
  const dailyPoints: Record<string, number> = {};

  for (const activity of activities) {
    if (activity.loggedDate >= beforeDate) continue;

    // Get date string (YYYY-MM-DD)
    const dateStr = formatDateOnlyFromUtcMs(activity.loggedDate);
    dailyPoints[dateStr] = (dailyPoints[dateStr] || 0) + activity.pointsEarned;
  }

  // Return max daily points, or 0 if no activities
  const values = Object.values(dailyPoints);
  return values.length > 0 ? Math.max(...values) : 0;
}

// ============================================
// Helper functions for outcome calculation
// ============================================

type MiniGameParticipant = {
  _id: Id<"miniGameParticipants">;
  miniGameId: Id<"miniGames">;
  userId: Id<"users">;
  initialState: any;
  partnerUserId?: Id<"users">;
  preyUserId?: Id<"users">;
  hunterUserId?: Id<"users">;
};

type MiniGame = {
  _id: Id<"miniGames">;
  challengeId: Id<"challenges">;
  type: "partner_week" | "hunt_week" | "pr_week";
  name: string;
  startsAt: number;
  endsAt: number;
  config: any;
};

type MutationDbCtx = Pick<MutationCtx, "db" | "runMutation">;
type ReadDbCtx = Pick<MutationCtx, "db">;

async function calculatePartnerWeekOutcomes(
  ctx: MutationDbCtx,
  miniGame: MiniGame,
  participants: MiniGameParticipant[],
  now: number,
) {
  const bonusPercentage = miniGame.config?.bonusPercentage ?? 10;

  for (const participant of participants) {
    if (!participant.partnerUserId) continue;

    // Calculate partner's points earned during game period
    const partnerPoints = await getPointsInPeriod(
      ctx,
      participant.partnerUserId,
      miniGame.challengeId,
      miniGame.startsAt,
      miniGame.endsAt,
    );

    const bonusPoints = Math.round(partnerPoints * (bonusPercentage / 100));

    // Get current points for final state
    const userChallenge = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q: any) =>
        q.eq("userId", participant.userId).eq("challengeId", miniGame.challengeId),
      )
      .first();

    // Update participant with outcome
    await ctx.db.patch(participant._id, {
      finalState: {
        points: userChallenge?.totalPoints ?? 0,
      },
      bonusPoints,
      outcome: {
        partnerWeekPoints: partnerPoints,
      },
    });

    // Award bonus activity
    if (bonusPoints !== 0) {
      await awardBonusActivity(
        ctx,
        participant,
        miniGame,
        bonusPoints,
        `Partner Week Bonus (${bonusPercentage}% of partner's ${partnerPoints} pts)`,
        now,
      );
    }
  }
}

async function calculateHuntWeekOutcomes(
  ctx: MutationDbCtx,
  miniGame: MiniGame,
  participants: MiniGameParticipant[],
  now: number,
) {
  const { outcomes } = await calculateSharedHuntWeekOutcomes(
    ctx,
    miniGame.challengeId,
    miniGame.startsAt,
    miniGame.endsAt,
    miniGame.config,
    participants,
  );

  for (const outcome of outcomes) {
    const participant = participants.find((entry) => entry.userId === outcome.userId);
    if (!participant) continue;

    // Get user's current challenge data
    const userChallenge = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q: any) =>
        q.eq("userId", participant.userId).eq("challengeId", miniGame.challengeId),
      )
      .first();

    // Update participant with outcome
    await ctx.db.patch(participant._id, {
      finalState: {
        rank: outcome.currentRank,
        points: userChallenge?.totalPoints ?? 0,
      },
      bonusPoints: outcome.bonusPoints,
      outcome: {
        caughtPrey: outcome.caughtPrey,
        wasCaught: outcome.wasCaught,
        initialRank: outcome.initialRank,
        finalRank: outcome.currentRank,
      },
    });

    // Award bonus activity
    if (outcome.bonusPoints !== 0) {
      const catchBonus = miniGame.config?.catchBonus ?? 75;
      const caughtPenalty = miniGame.config?.caughtPenalty ?? 25;
      let description = "Hunt Week: ";
      if (outcome.caughtPrey && outcome.wasCaught) {
        description += `Caught prey (+${catchBonus}) but was caught (-${caughtPenalty})`;
      } else if (outcome.caughtPrey) {
        description += `Caught prey! (+${catchBonus})`;
      } else if (outcome.wasCaught) {
        description += `Was caught (-${caughtPenalty})`;
      }

      await awardBonusActivity(
        ctx,
        participant,
        miniGame,
        outcome.bonusPoints,
        description,
        now,
      );
    }
  }
}

async function calculatePrWeekOutcomes(
  ctx: MutationDbCtx,
  miniGame: MiniGame,
  participants: MiniGameParticipant[],
  now: number,
) {
  const prBonus = miniGame.config?.prBonus ?? 100;

  for (const participant of participants) {
    const initialPr = participant.initialState?.dailyPr ?? 0;

    // Calculate max daily points and get activity breakdown for the best day
    const { maxPoints: weekMaxPoints, bestDayBreakdown } =
      await getMaxDailyPointsWithBreakdown(
        ctx,
        participant.userId,
        miniGame.challengeId,
        miniGame.startsAt,
        miniGame.endsAt,
      );

    const hitPr = weekMaxPoints > initialPr;
    const bonusPoints = hitPr ? prBonus : 0;

    // Get user's current challenge data
    const userChallenge = await ctx.db
      .query("userChallenges")
      .withIndex("userChallengeUnique", (q: any) =>
        q.eq("userId", participant.userId).eq("challengeId", miniGame.challengeId),
      )
      .first();

    // Update participant with outcome
    await ctx.db.patch(participant._id, {
      finalState: {
        points: userChallenge?.totalPoints ?? 0,
      },
      bonusPoints,
      outcome: {
        initialPr,
        weekMaxPoints,
        hitPr,
      },
    });

    // Award bonus activity
    if (bonusPoints !== 0) {
      // Build detailed description with activity breakdown
      const breakdownLines = bestDayBreakdown
        .map((a) => `• ${a.name}: ${a.points} pts`)
        .join("\n");
      const description = `PR Week Bonus: New daily PR! Best day: ${weekMaxPoints} pts (previous PR: ${initialPr} pts)\n${breakdownLines}`;

      await awardBonusActivity(
        ctx,
        participant,
        miniGame,
        bonusPoints,
        description,
        now,
      );
    }
  }
}

async function getPointsInPeriod(
  ctx: ReadDbCtx,
  userId: Id<"users">,
  challengeId: Id<"challenges">,
  startDate: number,
  endDate: number,
): Promise<number> {
  const activities = await ctx.db
    .query("activities")
    .withIndex("by_user_challenge_date", (q: any) =>
      q.eq("userId", userId).eq("challengeId", challengeId),
    )
    .filter(notDeleted)
    .collect();

  return activities
    .filter(
      (a: { loggedDate: number; source: string }) =>
        a.loggedDate >= startDate &&
        a.loggedDate <= endDate &&
        a.source !== "mini_game", // Exclude bonus activities from calculation
    )
    .reduce((sum: number, a: { pointsEarned: number }) => sum + a.pointsEarned, 0);
}

async function getMaxDailyPointsInPeriod(
  ctx: ReadDbCtx,
  userId: Id<"users">,
  challengeId: Id<"challenges">,
  startDate: number,
  endDate: number,
): Promise<number> {
  const { maxPoints } = await getMaxDailyPointsWithBreakdown(
    ctx,
    userId,
    challengeId,
    startDate,
    endDate,
  );
  return maxPoints;
}

async function getMaxDailyPointsWithBreakdown(
  ctx: ReadDbCtx,
  userId: Id<"users">,
  challengeId: Id<"challenges">,
  startDate: number,
  endDate: number,
): Promise<{
  maxPoints: number;
  bestDayBreakdown: Array<{ name: string; points: number }>;
}> {
  const activities = await ctx.db
    .query("activities")
    .withIndex("by_user_challenge_date", (q: any) =>
      q.eq("userId", userId).eq("challengeId", challengeId),
    )
    .filter(notDeleted)
    .collect();

  // Group by day (excluding mini_game bonus activities)
  const dailyPoints: Record<string, number> = {};
  const dailyActivities: Record<
    string,
    Array<{ activityTypeId: Id<"activityTypes">; points: number }>
  > = {};

  for (const activity of activities) {
    if (
      activity.loggedDate < startDate ||
      activity.loggedDate > endDate ||
      activity.source === "mini_game"
    )
      continue;

    const dateStr = formatDateOnlyFromUtcMs(activity.loggedDate);
    dailyPoints[dateStr] = (dailyPoints[dateStr] || 0) + activity.pointsEarned;

    if (!dailyActivities[dateStr]) dailyActivities[dateStr] = [];
    dailyActivities[dateStr].push({
      activityTypeId: activity.activityTypeId,
      points: activity.pointsEarned,
    });
  }

  const values = Object.entries(dailyPoints);
  if (values.length === 0) {
    return { maxPoints: 0, bestDayBreakdown: [] };
  }

  const [bestDate] = values.reduce((best, curr) =>
    curr[1] > best[1] ? curr : best,
  );

  // Look up activity type names for the best day
  const bestDayRaw = dailyActivities[bestDate] ?? [];
  const typeCache = new Map<string, string>();

  const breakdown: Array<{ name: string; points: number }> = [];
  for (const entry of bestDayRaw) {
    const typeId = entry.activityTypeId as string;
    if (!typeCache.has(typeId)) {
      const at = await ctx.db.get(entry.activityTypeId);
      typeCache.set(typeId, at?.name ?? "Activity");
    }
    breakdown.push({
      name: typeCache.get(typeId)!,
      points: entry.points,
    });
  }

  // Sort by points descending
  breakdown.sort((a, b) => b.points - a.points);

  return {
    maxPoints: Math.max(...values.map(([, pts]) => pts)),
    bestDayBreakdown: breakdown,
  };
}

async function awardBonusActivity(
  ctx: MutationDbCtx,
  participant: MiniGameParticipant,
  miniGame: MiniGame,
  bonusPoints: number,
  description: string,
  now: number,
) {
  // Someone who deleted their account mid-game has nothing left to award.
  if ((await ctx.db.get(participant.userId))?.deletedAt) return;

  // Find or create a mini-game bonus activity type
  let bonusActivityType = await ctx.db
    .query("activityTypes")
    .withIndex("challengeId", (q: any) =>
      q.eq("challengeId", miniGame.challengeId),
    )
    .filter((q: any) => q.eq(q.field("name"), "Mini-Game Bonus"))
    .first();

  if (!bonusActivityType) {
    // Create a mini-game bonus activity type
    const bonusActivityTypeId = await ctx.db.insert("activityTypes", {
      challengeId: miniGame.challengeId,
      name: "Mini-Game Bonus",
      description: "Bonus points awarded from mini-games",
      scoringConfig: { type: "fixed", basePoints: 0 },
      contributesToStreak: false,
      isNegative: false,
      createdAt: now,
      updatedAt: now,
    });
    bonusActivityType = await ctx.db.get(bonusActivityTypeId);
  }

  if (!bonusActivityType) {
    throw new Error("Failed to create Mini-Game Bonus activity type");
  }

  // Create the bonus activity
  const activityId = await insertActivity(ctx, {
    userId: participant.userId,
    challengeId: miniGame.challengeId,
    activityTypeId: bonusActivityType._id,
    loggedDate: now,
    pointsEarned: bonusPoints,
    notes: description,
    flagged: false,
    adminCommentVisibility: "internal",
    resolutionStatus: "resolved",
    source: "mini_game",
    externalId: `mini_game_${miniGame._id}_${participant.userId}`,
    externalData: {
      miniGameId: miniGame._id,
      miniGameType: miniGame.type,
      miniGameName: miniGame.name,
    },
    createdAt: now,
    updatedAt: now,
  });

  // Update participant with bonus activity reference
  await ctx.db.patch(participant._id, {
    bonusActivityId: activityId,
  });

  // Update user's total points
  const userChallenge = await ctx.db
    .query("userChallenges")
    .withIndex("userChallengeUnique", (q: any) =>
      q.eq("userId", participant.userId).eq("challengeId", miniGame.challengeId),
    )
    .first();

  if (userChallenge) {
    await ctx.db.patch(userChallenge._id, {
      totalPoints: userChallenge.totalPoints + bonusPoints,
      updatedAt: now,
    });
  }
}
