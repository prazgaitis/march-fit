import { api } from "@repo/backend";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import {
  fetchAuthMutation as mutate,
  fetchAuthQuery,
} from "@/lib/server-auth";
import { homeData } from "@/lib/home/convex";
import { mobileJson } from "@/lib/home/http";
import {
  formatDateOnlyFromUtcMs,
  parseDateOnlyToUtcMs,
} from "@/lib/date-only";

type MiniGameType = "partner_week" | "hunt_week" | "pr_week";

type ParticipantUser = {
  id: string;
  username: string;
  name?: string | null;
  avatarUrl?: string | null;
};

type MiniGameHistoryRow = {
  miniGame: {
    id: string;
    type: MiniGameType;
    name: string;
    status: "active" | "completed";
    startsAt: number;
    endsAt: number;
    config?: Record<string, unknown> | null;
  };
  participation: {
    id: string;
    initialState?: Record<string, unknown> | null;
    finalState?: Record<string, unknown> | null;
    bonusPoints?: number | null;
    outcome?: Record<string, unknown> | null;
    partnerUser?: ParticipantUser | null;
    preyUser?: ParticipantUser | null;
    hunterUser?: ParticipantUser | null;
  };
};

type ActiveMiniGameRow = {
  miniGame: {
    id: string;
    type: MiniGameType;
    name: string;
    startsAt: number;
    endsAt: number;
    config?: Record<string, unknown> | null;
  };
  participation: {
    id: string;
    initialState?: Record<string, unknown> | null;
    partnerUser?: ParticipantUser | null;
    preyUser?: ParticipantUser | null;
    hunterUser?: ParticipantUser | null;
  };
  liveData: {
    userCurrentPoints: number | null;
    partnerCurrentPoints: number | null;
    partnerPeriodPoints: number;
    preyCurrentPoints: number | null;
    hunterCurrentPoints: number | null;
    currentWeekMax: number;
  };
};

type ChallengeRow = {
  announcement?: string | null;
  announcementUpdatedAt?: number | null;
} | null;

type ParticipationRow = {
  dismissedAnnouncementAt?: number | null;
} | null;

const id = z.string().min(1).max(128);
const day = z.iso.date();
const command = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["list", "dismissAnnouncement"]) }),
  z.object({ action: z.literal("pokePartner"), userId: id }),
]);
const input = z.intersection(
  z.object({ challengeId: id, today: day }),
  command,
);

const q = api.queries;
const m = api.mutations;
const reject = (status = 400) => new Response(null, { status });

function num(
  obj: Record<string, unknown> | null | undefined,
  key: string,
): number | null {
  const value = obj?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function configNum(
  config: Record<string, unknown> | null | undefined,
  key: string,
  fallback: number,
): number {
  return num(config, key) ?? fallback;
}

function normalizePerson(user: ParticipantUser | null | undefined) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    name: user.name ?? null,
    avatarUrl: user.avatarUrl ?? null,
  };
}

function localDaysLeft(today: string, endDate: string): number {
  const todayMs = parseDateOnlyToUtcMs(today);
  const endMs = parseDateOnlyToUtcMs(endDate);
  if (!Number.isFinite(todayMs) || !Number.isFinite(endMs)) return 0;
  return Math.max(0, Math.round((endMs - todayMs) / 86_400_000));
}

function formatEventGame(
  item: MiniGameHistoryRow,
  activeStatus: ActiveMiniGameRow | undefined,
  options: { today: string; live: boolean; userId: string },
) {
  const { miniGame, participation } = item;
  const config = miniGame.config ?? {};
  const isActive = miniGame.status === "active";
  const useLive = isActive && activeStatus !== undefined;
  const start = formatDateOnlyFromUtcMs(miniGame.startsAt);
  const end = formatDateOnlyFromUtcMs(miniGame.endsAt);
  const daysLeft =
    isActive && options.live ? localDaysLeft(options.today, end) : null;

  if (miniGame.type === "partner_week") {
    const bonusPercentage = configNum(config, "bonusPercentage", 10);
    const partner = normalizePerson(
      activeStatus?.participation.partnerUser ?? participation.partnerUser,
    );
    const partnerRank = num(
      activeStatus?.participation.initialState ?? participation.initialState,
      "rank",
    );
    const partnerPoints = useLive
      ? activeStatus.liveData.partnerPeriodPoints
      : num(participation.outcome, "partnerWeekPoints");
    const bonus = useLive
      ? Math.round(
          activeStatus.liveData.partnerPeriodPoints * (bonusPercentage / 100),
        )
      : (participation.bonusPoints ?? 0);

    return {
      id: miniGame.id,
      type: miniGame.type,
      name: miniGame.name,
      status: miniGame.status,
      start,
      end,
      daysLeft,
      bonus,
      bonusIsPreview: useLive,
      ruleSummary: `Earn ${bonusPercentage}% of your partner's points during the week.`,
      partner: {
        person: partner,
        partnerRank,
        partnerPoints,
        bonusPercentage,
        canPoke:
          options.live &&
          isActive &&
          partner !== null &&
          partner.id !== options.userId,
      },
    };
  }

  if (miniGame.type === "hunt_week") {
    const catchBonus = configNum(config, "catchBonus", 75);
    const caughtPenalty = configNum(config, "caughtPenalty", 25);
    const prey = normalizePerson(
      activeStatus?.participation.preyUser ?? participation.preyUser,
    );
    const hunter = normalizePerson(
      activeStatus?.participation.hunterUser ?? participation.hunterUser,
    );
    const userPoints = useLive ? activeStatus.liveData.userCurrentPoints : null;
    const preyPoints = useLive ? activeStatus.liveData.preyCurrentPoints : null;
    const hunterPoints = useLive
      ? activeStatus.liveData.hunterCurrentPoints
      : null;

    const caughtPrey = useLive
      ? prey !== null &&
        userPoints !== null &&
        preyPoints !== null &&
        userPoints > preyPoints
      : participation.outcome?.caughtPrey === true;
    const wasCaught = useLive
      ? hunter !== null &&
        userPoints !== null &&
        hunterPoints !== null &&
        hunterPoints > userPoints
      : participation.outcome?.wasCaught === true;

    const preyGap =
      useLive && prey !== null && userPoints !== null && preyPoints !== null
        ? preyPoints - userPoints
        : null;
    const hunterGap =
      useLive && hunter !== null && userPoints !== null && hunterPoints !== null
        ? userPoints - hunterPoints
        : null;

    const bonus = useLive
      ? (caughtPrey ? catchBonus : 0) - (wasCaught ? caughtPenalty : 0)
      : (participation.bonusPoints ?? 0);

    return {
      id: miniGame.id,
      type: miniGame.type,
      name: miniGame.name,
      status: miniGame.status,
      start,
      end,
      daysLeft,
      bonus,
      bonusIsPreview: useLive,
      ruleSummary: `Catch prey +${catchBonus}. Get caught -${caughtPenalty}.`,
      hunt: {
        prey,
        hunter,
        caughtPrey,
        wasCaught,
        preyGap,
        hunterGap,
        catchBonus,
        caughtPenalty,
        userPoints,
        preyPoints,
        hunterPoints,
      },
    };
  }

  const prBonus = configNum(config, "prBonus", 100);
  const startingPr =
    num(
      activeStatus?.participation.initialState ?? participation.initialState,
      "dailyPr",
    ) ?? 0;
  const weekMax = useLive
    ? activeStatus.liveData.currentWeekMax
    : (num(participation.outcome, "weekMaxPoints") ?? 0);
  const hitPr = useLive
    ? weekMax > startingPr
    : participation.outcome?.hitPr === true;
  const progress = hitPr
    ? 100
    : startingPr > 0
      ? Math.min((weekMax / startingPr) * 100, 100)
      : 0;
  const pointsToGo = hitPr ? 0 : Math.max(0, startingPr - weekMax + 1);
  const bonus = useLive
    ? hitPr
      ? prBonus
      : 0
    : (participation.bonusPoints ?? 0);

  return {
    id: miniGame.id,
    type: miniGame.type,
    name: miniGame.name,
    status: miniGame.status,
    start,
    end,
    daysLeft,
    bonus,
    bonusIsPreview: useLive,
    ruleSummary: `Beat your best day to earn +${prBonus}.`,
    pr: {
      startingPr,
      weekMax,
      hitPr,
      progress,
      pointsToGo,
      prBonus,
    },
  };
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reject(415);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return reject(403);

  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reject();
  const a = parsed.data;
  const { challengeId, today } = a;

  try {
    const viewer = await getCurrentUser(true);
    if (!viewer) return reject(401);

    const ctx = await homeData.context(today);
    const live = ctx.challenge?.id === challengeId;
    if (!live && !ctx.history.some((c) => c.id === challengeId))
      return reject(403);
    const userId = ctx.account;

    switch (a.action) {
      case "list": {
        const [challenge, participation, history, active] = await Promise.all([
          fetchAuthQuery<ChallengeRow>(q.challenges.getById, { challengeId }),
          fetchAuthQuery<ParticipationRow>(
            q.participations.getCurrentUserParticipation,
            { challengeId },
          ),
          fetchAuthQuery<MiniGameHistoryRow[]>(q.miniGames.getUserHistory, {
            challengeId,
            userId,
          }),
          live
            ? fetchAuthQuery<ActiveMiniGameRow[]>(q.miniGames.getUserStatus, {
                challengeId,
                userId,
              })
            : Promise.resolve([]),
        ]);

        const rawAnnouncement = challenge?.announcement?.trim() || "";
        const dismissed = Boolean(
          participation?.dismissedAnnouncementAt &&
            challenge?.announcementUpdatedAt &&
            participation.dismissedAnnouncementAt >=
              challenge.announcementUpdatedAt,
        );
        const announcement =
          rawAnnouncement && !dismissed
            ? {
                text: rawAnnouncement,
                updatedAt: challenge?.announcementUpdatedAt ?? null,
                dismissible: live,
              }
            : null;

        const activeById = new Map(
          (active ?? []).map((row) => [row.miniGame.id, row]),
        );
        const games = (history ?? [])
          .map((item) =>
            formatEventGame(item, activeById.get(item.miniGame.id), {
              today,
              live,
              userId,
            }),
          )
          .sort((left, right) => {
            if (left.status !== right.status) {
              return left.status === "active" ? -1 : 1;
            }
            return right.start.localeCompare(left.start);
          });

        return mobileJson({
          challengeId,
          isArchived: !live,
          announcement,
          games,
        });
      }

      case "dismissAnnouncement": {
        if (!live) return reject(403);
        await mutate(m.challenges.dismissAnnouncement, { challengeId });
        return mobileJson({ ok: true });
      }

      case "pokePartner": {
        if (!live) return reject(403);
        if (a.userId === userId || !(await homeData.member(challengeId, a.userId)))
          return reject(403);
        await mutate(m.pokes.poke, { userId: a.userId, challengeId });
        return mobileJson({ ok: true });
      }
    }
  } catch {
    return reject(422);
  }
}
