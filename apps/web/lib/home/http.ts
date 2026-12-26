import { activityNoteFields } from "@/lib/rich-text-utils";
import { updateRequired } from "./app-version";
import { homeData } from "./convex";
import { homeStories } from "@/lib/story-utils";
import { getCurrentUser } from "@/lib/auth";
import { formatDateOnlyFromUtcMs } from "@/lib/date-only";

import { formatMetricValue } from "@/lib/activity-metric";
import { activityStats, activityTitle } from "@/lib/activity-summary";
import {
  getOptimizedMediaUrl,
  getOptimizedVideoPlaybackUrl,
  resolveMediaIds,
  isMediaOptimizationEnabled,
} from "@/lib/media-optimizer";

// Construct the runtime's Response explicitly, as in lib/rebuild-response.
// A mismatched Response prototype can produce an empty 500 on Vercel.
export function mobileJson(value: unknown) {
  return new Response(JSON.stringify(value), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function GET(request: Request) {
  // Apple Health reads `context` in the background. Keep it working so no workouts are missed.
  if (!new URL(request.url).searchParams.has("context")) {
    const refusal = updateRequired(request);
    if (refusal) return refusal;
  }
  const reference = request.headers.get("x-march-request");
  const trace = {
    reference: reference && /^[A-F0-9]{8}$/.test(reference) ? reference : null,
    requestId: request.headers.get("x-vercel-id"),
    build: Number(request.headers.get("x-march-build")) || null,
  };
  let stage = "session";
  try {
    const viewer = await getCurrentUser(true);
    if (!viewer) return new Response(null, { status: 401 });
    stage = "challenge";
    const response = await loadAccount(request, viewer, () => {
      stage = "feed";
    });
    // A runtime failure can occur after this handler returns a valid response.
    if (trace.reference)
      console.info("[ios] response ready", {
        ...trace,
        stage,
        status: response.status,
      });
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
  const current = await homeData.context(params.get("today"));
  // Newer apps open on the next challenge instead of the last one.
  const opensUpcoming = params.has("upcoming") && current.upcoming.length > 0;
  const archive =
    params.get("archive") ??
    (params.has("home") &&
    !current.challenge &&
    !opensUpcoming &&
    !params.has("context")
      ? (current.history?.[0]?.id ?? null)
      : null);
  const past = current.history?.find(
    (item: { id: string }) => item.id === archive,
  );
  if (archive !== null && !past) return new Response(null, { status: 404 });
  const context = past ? { ...current, challenge: past } : current;
  if (!context.challenge || params.has("context")) return mobileJson(context);
  onFeed();
  const filter = params.get("filter");
  const challengeId = context.challenge.id;
  if (params.has("stories")) {
    const result = await homeData.stories(challengeId);
    return mobileJson({
      ...context,
      stories: homeStories(
        result.page,
        challengeId,
        isMediaOptimizationEnabled(viewer.email),
      ),
    });
  }
  const profileId = params.get("profile");
  const leaderboard = params.has("leaderboard");
  let participant;
  let achievements;
  if (leaderboard) {
    const rows = await homeData.standings(challengeId);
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
    participant = await homeData.member(challengeId, profileId);
    if (!participant) return new Response(null, { status: 404 });
    if (!params.has("cursor")) {
      const awards = await homeData.awards(challengeId, participant.id);
      achievements = awards.flatMap((award) =>
        award ? [{ name: award.name, bonus: award.bonusPoints }] : [],
      );
    }
  }
  const feed = await homeData.feed(
    challengeId,
    filter,
    params.get("cursor"),
    participant?.id,
  );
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
        reposts,
        repostedByUser,
      }) => {
        const media = isMediaOptimizationEnabled(viewer.email)
          ? resolveMediaIds(activity).flatMap((id) => {
              const url = getOptimizedMediaUrl(id);
              const videoUrl = id.startsWith("cfs:")
                ? getOptimizedVideoPlaybackUrl(id).hls
                : undefined;
              return url ? [{ url, videoUrl }] : [];
            })
          : [];
        if (!media.length) {
          const urls = mediaUrls.length ? mediaUrls : [activity.imageUrl];
          for (const url of urls) if (url) media.push({ url, videoUrl: undefined });
        }
        return {
          userId: activity.userId,
          username: user?.username,
          avatar: user?.avatarUrl,
          createdAt: activity.createdAt,
          metric: formatMetricValue(
            activity.metrics,
            activityType?.scoringConfig,
          ),
          ...activityTitle(activity, activityType),
          stats: activityStats(activity, activityType).slice(0, 2),
          source: activity.source,
          localTime: activity.localTime,
          reposts,
          repostedByUser,
          bonus: !!activity.triggeredBonuses?.length,
          likes,
          comments,
          likedByUser,
          id: activity._id,
          author: user?.name || user?.username || "Member",
          sport: activityType?.name ?? "Workout",
          points: activity.pointsEarned,
          day: formatDateOnlyFromUtcMs(activity.loggedDate),
          ...activityNoteFields(activity.notes),
          media,
          // Installed apps that predate `media` read only the first item.
          videoUrl: media[0]?.videoUrl,
          photo: media[0]?.url,
        };
      },
    ),
  });
}
