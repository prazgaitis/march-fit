import { api } from "@repo/backend";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { parseDateOnlyToUtcMs } from "@/lib/date-only";
import { homeData } from "@/lib/home/convex";
import { mobileJson } from "@/lib/home/http";
import { activityNoteFields } from "@/lib/rich-text-utils";
import { fetchAuthQuery } from "@/lib/server-auth";

const id = z.string().min(1).max(128);
const day = z.iso.date();

const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cumulative") }),
  z.object({
    action: z.literal("weekly"),
    weekNumber: z.number().int().min(1).max(52).optional(),
  }),
  z.object({
    action: z.literal("ledger"),
    userId: id.optional(),
  }),
  z.object({ action: z.literal("catalog") }),
]);

const input = z.intersection(
  z.object({ challengeId: id, today: day }),
  command,
);

const q = api.queries;
const DAY_MS = 86_400_000;
const reject = (status = 400) => new Response(null, { status });

type CategoryUser = {
  id: string;
  name: string | null;
  username: string;
  avatarUrl: string | null;
  gender?: string | null;
};

type CumulativeEntry = {
  rank: number;
  user: CategoryUser;
  totalPoints: number;
  totalMetricValue: number;
};

type CumulativeResult = {
  categories: Array<{
    category: { id: string; name: string; unit: string | null };
    women: CumulativeEntry[];
    men: CumulativeEntry[];
    noGender: CumulativeEntry[];
  }>;
} | null;

type WeeklyResult = {
  weekNumber: number;
  totalWeeks: number;
  currentWeek: number;
  categories: Array<{
    category: { id: string; name: string; unit: string | null };
    entries: Array<{
      rank: number;
      user: CategoryUser;
      weeklyPoints: number;
      totalMetricValue: number;
    }>;
  }>;
} | null;

type LedgerActivity = {
  id: string;
  activityTypeName: string;
  isNegative: boolean;
  pointsEarned: number;
  basePoints: number;
  bonusPoints: number;
  triggeredBonuses?: Array<{ description: string; bonusPoints: number }>;
  notes?: string | null;
};

type LedgerDay = {
  date: string;
  streakBonus: number;
  activityBasePoints: number;
  activityBonusPoints: number;
  activityPoints: number;
  dayTotal: number;
  activities: LedgerActivity[];
};

type LedgerResult = {
  user: { id: string; name?: string | null; username: string };
  challenge: { id: string; name: string };
  totalPoints: number;
  totalActivityPoints: number;
  totalActivityBasePoints?: number;
  totalActivityBonusPoints?: number;
  totalStreakBonus: number;
  streakMinPoints: number;
  days: LedgerDay[];
} | null;

type AvailabilityCategory = {
  _id: string;
  name: string;
  sortOrder?: number;
};

type AvailabilityActivityType = {
  _id: string;
  name: string;
  description?: string;
  categoryId?: string;
  contributesToStreak: boolean;
  isNegative: boolean;
  sortOrder?: number;
  displayOrder?: number;
  maxPerChallenge?: number;
  validWeeks?: number[];
  availableInFinalDays?: boolean;
  bonusThresholds?: Array<{
    metric: string;
    threshold: number;
    bonusPoints: number;
    description: string;
  }>;
  scoringConfig?: Record<string, unknown>;
  availableThisWeek: boolean;
  challengeUsed: number;
  weekUsed: number;
  isSpecial: boolean;
  effectiveMaxPerChallenge?: number;
  isMaxedOut: boolean;
};

type AvailabilityResult = {
  activityTypes: AvailabilityActivityType[];
  categories: Record<string, AvailabilityCategory>;
  currentWeek: number;
  totalWeeks: number;
  specialsUsedThisWeek: number;
  specialsPerWeekLimit: number;
  todayStreakPoints: number;
  streakMinPoints: number;
} | null;

type AchievementProgressItem = {
  achievementId: string;
  name: string;
  description: string;
  bonusPoints: number;
  criteriaType: string;
  currentCount: number;
  requiredCount: number;
  isEarned: boolean;
};

type AchievementProgressResult = AchievementProgressItem[] | null;

type ScoringConfigRaw = {
  type?: string;
  unit?: string;
  pointsPerUnit?: number;
  basePoints?: number;
  points?: number;
  fixedPoints?: number;
  freebiesPerDay?: number;
  dailyFreeUnits?: number;
  maxUnits?: number;
  metric?: string;
  tiers?: Array<{ maxValue?: number; points: number }>;
  optionalBonuses?: Array<{
    name: string;
    bonusPoints: number;
    description?: string;
  }>;
  variants?: Record<
    string,
    { name: string; points?: number; pointsPerUnit?: number; unit?: string }
  >;
};

function localWeekNumber(start: string, today: string): number {
  const startMs = parseDateOnlyToUtcMs(start);
  const todayMs = parseDateOnlyToUtcMs(today);
  const days = Math.floor((todayMs - startMs) / DAY_MS);
  return days < 0 ? 0 : Math.floor(days / 7) + 1;
}

function estimatedTotalWeeks(start: string, end: string): number {
  const startMs = parseDateOnlyToUtcMs(start);
  const endMs = parseDateOnlyToUtcMs(end);
  const days = Math.max(1, Math.floor((endMs - startMs) / DAY_MS) + 1);
  return Math.ceil(days / 7);
}

function cleanDescription(description: string | undefined): string | null {
  if (!description) return null;
  const cleaned = description
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?p>/gi, "\n")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, "$1")
    .replace(/https?:\/\/[^\s)]+/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned || null;
}

function normalizeScoringConfig(raw: Record<string, unknown> | undefined) {
  const config = (raw ?? {}) as ScoringConfigRaw;
  const fixedPoints =
    typeof config.fixedPoints === "number"
      ? config.fixedPoints
      : typeof config.points === "number"
        ? config.points
        : null;
  const dailyFreeUnits =
    typeof config.freebiesPerDay === "number"
      ? config.freebiesPerDay
      : typeof config.dailyFreeUnits === "number"
        ? config.dailyFreeUnits
        : null;
  const tiers = Array.isArray(config.tiers)
    ? config.tiers.map((tier) => ({
        maxValue: typeof tier.maxValue === "number" ? tier.maxValue : null,
        points: tier.points,
      }))
    : [];
  const optionalBonuses = Array.isArray(config.optionalBonuses)
    ? config.optionalBonuses.map((bonus) => ({
        name: bonus.name,
        bonusPoints: bonus.bonusPoints,
        description: bonus.description ?? null,
      }))
    : [];
  const variants =
    config.variants && typeof config.variants === "object"
      ? Object.values(config.variants).map((variant) => ({
          name: variant.name,
          points: typeof variant.points === "number" ? variant.points : null,
          pointsPerUnit:
            typeof variant.pointsPerUnit === "number"
              ? variant.pointsPerUnit
              : null,
          unit: variant.unit ?? null,
        }))
      : [];

  return {
    type: config.type ?? null,
    unit: config.unit ?? null,
    pointsPerUnit:
      typeof config.pointsPerUnit === "number" ? config.pointsPerUnit : null,
    fixedPoints,
    dailyFreeUnits,
    maxUnits: typeof config.maxUnits === "number" ? config.maxUnits : null,
    metric: config.metric ?? null,
    tiers,
    optionalBonuses,
    variants,
  };
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return reject(415);
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return reject(403);
  }
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reject();

  const a = parsed.data;
  const { challengeId, today } = a;

  try {
    const viewer = await getCurrentUser(true);
    if (!viewer) return reject(401);

    const ctx = await homeData.context(today);
    const live = ctx.challenge?.id === challengeId;
    const challengeSummary = live
      ? ctx.challenge
      : ctx.history.find((c) => c.id === challengeId);
    if (!challengeSummary) return reject(403);

    switch (a.action) {
      case "cumulative": {
        const result = await fetchAuthQuery<CumulativeResult>(
          q.participations.getCumulativeCategoryLeaderboard,
          { challengeId },
        );
        if (!result) return reject(404);
        return mobileJson({
          isArchived: !live,
          categories: result.categories,
        });
      }

      case "weekly": {
        const localCurrent = localWeekNumber(challengeSummary.start, today);
        const totalEstimate = estimatedTotalWeeks(
          challengeSummary.start,
          challengeSummary.end,
        );
        const requestedWeek =
          a.weekNumber ??
          (live && localCurrent >= 1 && localCurrent <= totalEstimate
            ? localCurrent
            : 1);

        const result = await fetchAuthQuery<WeeklyResult>(
          q.participations.getWeeklyCategoryLeaderboard,
          { challengeId, weekNumber: requestedWeek },
        );
        if (!result) return reject(404);

        const currentWeek =
          live && localCurrent >= 1 && localCurrent <= result.totalWeeks
            ? localCurrent
            : 0;

        return mobileJson({
          weekNumber: result.weekNumber,
          totalWeeks: result.totalWeeks,
          currentWeek,
          isArchived: !live,
          categories: result.categories,
        });
      }

      case "ledger": {
        const targetUserId = a.userId ?? ctx.account;
        const result = await fetchAuthQuery<LedgerResult>(q.users.getLedger, {
          userId: targetUserId,
          challengeId,
        });
        if (!result) return reject(404);

        let runningTotal = 0;
        const runningTotals = new Map<string, number>();
        for (const dayRow of [...result.days].reverse()) {
          runningTotal += dayRow.dayTotal;
          runningTotals.set(dayRow.date, runningTotal);
        }

        const totalActivityBasePoints =
          result.totalActivityBasePoints ?? result.totalActivityPoints;
        const totalActivityBonusPoints = result.totalActivityBonusPoints ?? 0;

        return mobileJson({
          user: {
            id: result.user.id,
            name: result.user.name ?? null,
            username: result.user.username,
          },
          challenge: result.challenge,
          isArchived: !live,
          totalPoints: result.totalPoints,
          totalActivityPoints: result.totalActivityPoints,
          totalActivityBasePoints,
          totalActivityBonusPoints,
          totalStreakBonus: result.totalStreakBonus,
          streakMinPoints: result.streakMinPoints,
          days: result.days.map((dayRow) => ({
            date: dayRow.date,
            streakBonus: dayRow.streakBonus,
            activityBasePoints: dayRow.activityBasePoints,
            activityBonusPoints: dayRow.activityBonusPoints,
            activityPoints: dayRow.activityPoints,
            dayTotal: dayRow.dayTotal,
            runningTotal: runningTotals.get(dayRow.date) ?? dayRow.dayTotal,
            activities: dayRow.activities.map((act) => ({
              id: act.id,
              activityTypeName: act.activityTypeName,
              isNegative: act.isNegative,
              pointsEarned: act.pointsEarned,
              basePoints: act.basePoints,
              bonusPoints: act.bonusPoints,
              triggeredBonuses: act.triggeredBonuses ?? [],
              notes: activityNoteFields(act.notes).notes ?? null,
            })),
          })),
        });
      }

      case "catalog": {
        const todayDateMs = parseDateOnlyToUtcMs(today);
        const [availability, achievements] = await Promise.all([
          fetchAuthQuery<AvailabilityResult>(
            q.activityTypes.getAvailabilityForUser,
            { challengeId, todayDateMs },
          ),
          fetchAuthQuery<AchievementProgressResult>(
            q.achievements.getUserProgress,
            { challengeId },
          ),
        ]);
        if (!availability) return reject(404);

        const categories = Object.values(availability.categories)
          .map((c) => ({
            id: c._id,
            name: c.name,
            sortOrder: c.sortOrder ?? null,
          }))
          .sort((a, b) => {
            const aOrder = a.sortOrder ?? 9999;
            const bOrder = b.sortOrder ?? 9999;
            if (aOrder !== bOrder) return aOrder - bOrder;
            return a.name.localeCompare(b.name);
          });

        const activityTypes = availability.activityTypes.map((type) => ({
          id: type._id,
          name: type.name,
          description: cleanDescription(type.description),
          categoryId: type.categoryId ?? null,
          contributesToStreak: type.contributesToStreak,
          isNegative: type.isNegative,
          sortOrder: type.sortOrder ?? type.displayOrder ?? null,
          maxPerChallenge: type.maxPerChallenge ?? null,
          validWeeks: type.validWeeks ?? [],
          availableInFinalDays: type.availableInFinalDays ?? false,
          bonusThresholds: (type.bonusThresholds ?? []).map((b) => ({
            metric: b.metric,
            threshold: b.threshold,
            bonusPoints: b.bonusPoints,
            description: b.description,
          })),
          scoring: normalizeScoringConfig(
            type.scoringConfig as Record<string, unknown> | undefined,
          ),
          availableThisWeek: type.availableThisWeek,
          challengeUsed: type.challengeUsed,
          weekUsed: type.weekUsed,
          isSpecial: type.isSpecial,
          effectiveMaxPerChallenge: type.effectiveMaxPerChallenge ?? null,
          isMaxedOut: type.isMaxedOut,
        }));

        return mobileJson({
          isArchived: !live,
          currentWeek: availability.currentWeek,
          totalWeeks: availability.totalWeeks,
          specialsUsedThisWeek: availability.specialsUsedThisWeek,
          specialsPerWeekLimit: availability.specialsPerWeekLimit,
          todayStreakPoints: availability.todayStreakPoints,
          streakMinPoints: availability.streakMinPoints,
          categories,
          activityTypes,
          achievements: (achievements ?? []).map((item) => ({
            achievementId: item.achievementId,
            name: item.name,
            description: item.description,
            bonusPoints: item.bonusPoints,
            criteriaType: item.criteriaType,
            currentCount: item.currentCount,
            requiredCount: item.requiredCount,
            isEarned: item.isEarned,
          })),
        });
      }
    }
  } catch (error) {
    console.error("[ios] competition request failed", {
      action: a.action,
      errorType: error instanceof Error ? error.name : "unknown",
    });
    return reject(503);
  }
}
