import { query } from "../_generated/server";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { getChallengeWeekNumber, getTotalWeeks } from "../lib/weeks";
import {
  PLACEMENT_COUNT,
  getWeeklyPlacementPoints,
  getCumulativePlacementPoints,
} from "../lib/categoryLeaderPoints";
import { isCurrentUserChallengeAdmin } from "../lib/challengeAdmin";

/**
 * Preview category leader awards for a given week or cumulative.
 *
 * weekNumber 1–N  → weekly awards (top 3 per category, overall)
 * weekNumber 0    → cumulative awards (top 3 per category, split by gender:
 *                    women's and men's/open divisions)
 *
 * Leaders are ranked by totalMetricValue (raw metric, e.g. miles) so that
 * bonus points (marathon bonus, media bonus, etc.) don't distort rankings.
 */
export const previewWeeklyAwards = query({
  args: {
    challengeId: v.id("challenges"),
    weekNumber: v.number(), // 0 = cumulative
  },
  handler: async (ctx, args) => {
    if (!(await isCurrentUserChallengeAdmin(ctx, args.challengeId))) return null;

    const challenge = await ctx.db.get(args.challengeId);
    if (!challenge) return null;

    const totalWeeks = getTotalWeeks(challenge.durationDays);
    const currentWeek = getChallengeWeekNumber(challenge.startDate, Date.now());
    const isCumulative = args.weekNumber === 0;
    const weekNumber = isCumulative
      ? 0
      : Math.max(1, Math.min(args.weekNumber, totalWeeks));

    const placementPoints = isCumulative
      ? getCumulativePlacementPoints(challenge.durationDays)
      : getWeeklyPlacementPoints(weekNumber);

    // Find all existing category_leader awards for this challenge
    const existingAwards = await ctx.db
      .query("activities")
      .withIndex("sourceExternalId", (q) =>
        q.eq("source", "category_leader")
      )
      .filter((q) =>
        q.and(
          q.eq(q.field("challengeId"), args.challengeId),
          q.eq(q.field("deletedAt"), undefined),
        )
      )
      .collect();

    const appliedWeeks = new Set<number>();
    for (const a of existingAwards) {
      if (!a.externalId) continue;
      if (a.externalId.startsWith("category_leader_cumulative_")) {
        appliedWeeks.add(0);
      } else {
        const match = a.externalId.match(/^category_leader_week_(\d+)_/);
        if (match) appliedWeeks.add(Number(match[1]));
      }
    }
    const alreadyApplied = appliedWeeks.has(weekNumber);

    // Get leaderboard categories
    const leaderboardCategories = await getLeaderboardCategories(
      ctx,
      args.challengeId
    );

    if (leaderboardCategories.length === 0) {
      return {
        weekNumber,
        totalWeeks,
        currentWeek,
        isCumulative,
        alreadyApplied,
        appliedWeeks: [...appliedWeeks],
        placementPoints,
        awards: [],
      };
    }

    // Build awards per category
    const userCache = new Map<string, any>();
    const getUser = async (userId: Id<"users">) => {
      const key = userId as string;
      if (!userCache.has(key)) {
        const user = await ctx.db.get(userId);
        userCache.set(
          key,
          user
            ? {
                userId: user._id,
                name: user.name ?? null,
                username: user.username,
                avatarUrl: user.avatarUrl ?? null,
                gender: user.gender ?? null,
              }
            : null
        );
      }
      return userCache.get(key);
    };

    // Look up the primary unit for each category (from the first activity type's scoringConfig)
    const activityTypes = await ctx.db
      .query("activityTypes")
      .withIndex("challengeId", (q: any) => q.eq("challengeId", args.challengeId))
      .collect();

    const categoryUnitMap = new Map<string, string>();
    for (const at of activityTypes) {
      if (!at.categoryId) continue;
      const catKey = at.categoryId as string;
      if (categoryUnitMap.has(catKey)) continue;
      const config = (at.scoringConfig as Record<string, unknown>) ?? {};
      const unit = config["unit"] as string | undefined;
      if (unit) categoryUnitMap.set(catKey, unit);
    }

    const awards = await Promise.all(
      leaderboardCategories.map(async (cat) => {
        const sorted = isCumulative
          ? await getCumulativeLeaders(ctx, args.challengeId, cat._id)
          : await getWeeklyLeaders(
              ctx,
              args.challengeId,
              cat._id,
              weekNumber
            );

        if (sorted.length === 0) return null;

        const buildPlacements = async (entries: any[], division: string | null) => {
          const DISPLAY_COUNT = 5;
          const placements = await Promise.all(
            entries.slice(0, DISPLAY_COUNT).map(async (entry: any, index: number) => {
              const user = await getUser(entry.userId);
              if (!user) return null;
              return {
                placement: index + 1,
                user,
                totalPoints: entry.totalPoints,
                totalMetricValue: entry.totalMetricValue ?? 0,
                bonusPoints: index < PLACEMENT_COUNT ? placementPoints[index] : 0,
              };
            })
          );

          return {
            division,
            placements: placements.filter(
              (p): p is NonNullable<typeof p> => p !== null
            ),
          };
        };

        if (isCumulative) {
          // Split by gender for cumulative preview
          const women: any[] = [];
          const open: any[] = [];

          for (const entry of sorted) {
            const user = await getUser(entry.userId);
            if (!user) continue;
            if (user.gender === "female") {
              women.push(entry);
            } else {
              open.push(entry);
            }
          }

          const divisions = await Promise.all([
            buildPlacements(women, "women"),
            buildPlacements(open, "open"),
          ]);

          return {
            category: {
              id: cat._id,
              name: cat.name,
              unit: categoryUnitMap.get(cat._id as string) ?? null,
            },
            divisions: divisions.filter((d) => d.placements.length > 0),
          };
        } else {
          // Overall for weekly
          const division = await buildPlacements(sorted, null);

          return {
            category: {
              id: cat._id,
              name: cat.name,
              unit: categoryUnitMap.get(cat._id as string) ?? null,
            },
            divisions: division.placements.length > 0 ? [division] : [],
          };
        }
      })
    );

    return {
      weekNumber,
      totalWeeks,
      currentWeek,
      isCumulative,
      alreadyApplied,
      appliedWeeks: [...appliedWeeks],
      placementPoints,
      awards: awards
        .filter((a): a is NonNullable<typeof a> => a !== null)
        .filter((a) => a.divisions.length > 0)
        .sort((a, b) => a.category.name.localeCompare(b.category.name)),
    };
  },
});

async function getLeaderboardCategories(
  ctx: { db: any },
  challengeId: Id<"challenges">
) {
  const activityTypes = await ctx.db
    .query("activityTypes")
    .withIndex("challengeId", (q: any) => q.eq("challengeId", challengeId))
    .collect();

  const uniqueCategoryIds = [
    ...new Set(
      activityTypes
        .map((at: any) => at.categoryId as string | undefined)
        .filter((id: any): id is string => !!id)
    ),
  ] as string[];

  if (uniqueCategoryIds.length === 0) return [];

  const categoryDocs = await Promise.all(
    uniqueCategoryIds.map((id) => ctx.db.get(id as Id<"categories">))
  );

  return categoryDocs.filter(
    (c: any): c is NonNullable<typeof c> =>
      c !== null && c.showInCategoryLeaderboard === true
  );
}

/**
 * Sort by totalMetricValue (raw metric like miles) so bonus points don't
 * distort rankings. Falls back to totalPoints when metric data isn't
 * populated yet (pre-backfill).
 */
function sortByMetric(entries: any[]): any[] {
  const hasMetricData = entries.some((p: any) => (p.totalMetricValue ?? 0) > 0);
  if (hasMetricData) {
    return entries.sort(
      (a: any, b: any) =>
        (b.totalMetricValue ?? 0) - (a.totalMetricValue ?? 0)
    );
  }
  // Fallback: no metric data yet, use totalPoints
  return entries.sort((a: any, b: any) => b.totalPoints - a.totalPoints);
}

async function getWeeklyLeaders(
  ctx: { db: any },
  challengeId: Id<"challenges">,
  categoryId: Id<"categories">,
  weekNumber: number
) {
  const points = await ctx.db
    .query("weeklyCategoryPoints")
    .withIndex("weekCategory", (q: any) =>
      q
        .eq("challengeId", challengeId)
        .eq("weekNumber", weekNumber)
        .eq("categoryId", categoryId)
    )
    .collect();

  return sortByMetric(
    points.filter((p: any) => p.totalPoints > 0 || (p.totalMetricValue ?? 0) > 0)
  );
}

async function getCumulativeLeaders(
  ctx: { db: any },
  challengeId: Id<"challenges">,
  categoryId: Id<"categories">
) {
  const points = await ctx.db
    .query("categoryPoints")
    .withIndex("challengeCategory", (q: any) =>
      q.eq("challengeId", challengeId).eq("categoryId", categoryId)
    )
    .collect();

  return sortByMetric(
    points.filter((p: any) => p.totalPoints > 0 || (p.totalMetricValue ?? 0) > 0)
  );
}
