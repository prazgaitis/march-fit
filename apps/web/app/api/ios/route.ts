import type { Doc } from "@repo/backend/_generated/dataModel";
import { api } from "@repo/backend";
import type { FunctionReturnType } from "convex/server";
import { getCurrentUser } from "@/lib/auth";
import { fetchAuthMutation, fetchAuthQuery } from "@/lib/server-auth";
import { formatDateOnlyFromUtcMs } from "@/lib/date-only";

import { formatMetricValue } from "@/lib/activity-metric";
import {
  getOptimizedMediaUrl,
  resolveMediaIds,
  isMediaOptimizationEnabled,
} from "@/lib/media-optimizer";

type FeedItem = {
  activity: Doc<"activities">;
  user: Pick<Doc<"users">, "name" | "username" | "avatarUrl"> | null;
  activityType: {
    name: string;
    scoringConfig?: Record<string, unknown>;
  } | null;
  mediaUrls: string[];
  likes: number;
  comments: number;
  likedByUser: boolean;
};

// Construct the runtime's Response explicitly, as in lib/rebuild-response.
// A mismatched Response prototype can produce an empty 500 on Vercel.
function mobileJson(value: unknown) {
  return new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
  });
}

export async function GET(request: Request) {
  const reference = request.headers.get("x-march-request");
  const trace = {
    reference: reference && /^[A-F0-9]{8}$/.test(reference) ? reference : null,
    requestId: request.headers.get("x-vercel-id"),
  };
  let stage = "session";
  try {
    const viewer = await getCurrentUser(true);
    if (!viewer) return new Response(null, { status: 401 });
    stage = "challenge";
    const response = await loadAccount(request, viewer, () => { stage = "feed"; });
    // A runtime failure can occur after this handler returns a valid response.
    if (trace.reference) console.info("[ios] response ready", { ...trace, stage, status: response.status });
    return response;
  } catch (error) {
    console.error("[ios] account request failed", {
      ...trace,
      stage,
      errorType: error instanceof Error ? error.name : "unknown",
    });
    return new Response(null, { status: 503 });
  }
}

async function loadAccount(
  request: Request,
  viewer: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  onFeed: () => void,
) {
  const params = new URL(request.url).searchParams;
  const current = await fetchAuthQuery<
    FunctionReturnType<typeof api.queries.activities.currentMobileChallenge>
  >(api.queries.activities.currentMobileChallenge, {
    today: params.get("today"),
  });
  const archive = params.get("archive");
  const past = current.history?.find((item: { id: string }) => item.id === archive);
  if (archive !== null && !past) return new Response(null, { status: 404 });
  const context = past ? { ...current, challenge: past } : current;
  if (!context.challenge || params.has("context"))
    return mobileJson(context);
  onFeed();
  const filter = params.get("filter");
  const challengeId = context.challenge.id;
  const profileId = params.get("profile");
  const leaderboard = params.has("leaderboard");
  let participant;
  let achievements;
  if (leaderboard) {
    const rows = await fetchAuthQuery<
      Array<{
        user: Pick<Doc<"users">, "name" | "username" | "avatarUrl"> & {
          id: string;
        };
        rank: number;
        totalPoints: number;
        currentStreak: number;
      }>
    >(api.queries.participations.getFullLeaderboard, { challengeId });
    const standings = rows.map(
      ({ user, rank, totalPoints, currentStreak }) => ({
        id: user.id,
        username: user.username,
        name: user.name || user.username,
        avatar: user.avatarUrl,
        rank,
        points: totalPoints,
        streak: currentStreak,
      }),
    );
    return mobileJson({ ...context, standings });
  }
  if (profileId !== null) {
    participant = await fetchAuthQuery<
      FunctionReturnType<typeof api.queries.participations.getMemberSummary>
    >(api.queries.participations.getMemberSummary, { challengeId, userId: profileId });
    if (!participant) return new Response(null, { status: 404 });
    if (!params.has("cursor")) {
      const awards = await fetchAuthQuery<
        Array<Pick<Doc<"achievements">, "name" | "bonusPoints"> | null>
      >(api.queries.achievements.getEarnedByUser, {
        challengeId,
        userId: participant.id,
      });
      achievements = awards.flatMap((award) =>
        award ? [{ name: award.name, bonus: award.bonusPoints }] : [],
      );
    }
  }
  const feed: { page: FeedItem[]; isDone?: boolean; continueCursor?: string } =
    !participant && filter === "for_you"
      ? await fetchAuthQuery<{ page: FeedItem[] }>(
          api.queries.algorithmicFeed.getAlgorithmicFeed,
          { challengeId, resultLimit: 30 },
        )
      : await fetchAuthQuery<{
          page: FeedItem[];
          isDone: boolean;
          continueCursor: string;
        }>(api.queries.activities.getChallengeFeed, {
          challengeId,
          ...(participant
            ? { userId: participant.id }
            : { followingOnly: filter === "following" }),
          paginationOpts: { numItems: 30, cursor: params.get("cursor") },
        });
  return mobileJson({
    ...context,
    participant,
    achievements,
    cursor: feed.isDone ? null : (feed.continueCursor ?? null),
    posts: feed.page.map(
      ({
        activity,
        user,
        activityType,
        mediaUrls,
        likes,
        comments,
        likedByUser,
      }: FeedItem) => {
        const mediaId = isMediaOptimizationEnabled(viewer.email)
          ? resolveMediaIds(activity)[0]
          : undefined;
        return {
          userId: activity.userId,
          username: user?.username,
          avatar: user?.avatarUrl,
          createdAt: activity.createdAt,
          metric: formatMetricValue(
            activity.metrics,
            activityType?.scoringConfig,
          ),
          bonus: !!activity.triggeredBonuses?.length,
          likes,
          comments,
          likedByUser,
          id: activity._id,
          author: user?.name || user?.username || "Member",
          sport: activityType?.name ?? "Workout",
          points: activity.pointsEarned,
          day: formatDateOnlyFromUtcMs(activity.loggedDate),
          notes: activity.notes,
          photo:
            (mediaId && getOptimizedMediaUrl(mediaId)) ||
            mediaUrls[0] ||
            activity.imageUrl,
        };
      },
    ),
  });
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null, { status: 415 });
  }
  const viewer = await getCurrentUser(true).catch(() => undefined);
  if (viewer === undefined) return new Response(null, { status: 503 });
  if (!viewer) return new Response(null, { status: 401 });
  try {
    const result = await fetchAuthMutation(
      api.mutations.activities.importHealthWorkout,
      await request.json(),
    );
    return mobileJson({ result });
  } catch {
    return new Response(null, { status: 422 });
  }
}
