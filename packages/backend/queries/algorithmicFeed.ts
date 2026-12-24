import { query, type QueryCtx } from "../_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { getCurrentUser } from "../lib/ids";
import { notDeleted, withoutAdminNotes } from "../lib/activityFilters";
import { hasAnyMedia } from "../lib/activityMedia";
import {
  FOLLOWING_BOOST,
  computeAffinityBoost,
  computeDecayedScore,
  orderForYou,
} from "../lib/feedScoring";
import { hiddenUserIds } from "../lib/blocks";
import { canViewChallenge } from "../lib/challengeAccess";
import { countActivityComments } from "../lib/comments";

async function rankCandidates(
  ctx: QueryCtx,
  args: {
    challengeId: Id<"challenges">;
    candidateLimit?: number;
  },
) {
  const now = Date.now();
  const candidateLimit = Math.min(
    Math.max(args.candidateLimit ?? 200, 10),
    500,
  );
  const currentUser = await getCurrentUser(ctx);

  let followingIds: Set<string> | null = null;
  let affinityByAuthor: Map<string, number> | null = null;
  if (currentUser) {
    const [follows, affinities] = await Promise.all([
      ctx.db
        .query("follows")
        .withIndex("followerId", (q) => q.eq("followerId", currentUser._id))
        .collect(),
      ctx.db
        .query("userAffinities")
        .withIndex("challengeViewer", (q) =>
          q
            .eq("challengeId", args.challengeId)
            .eq("viewerUserId", currentUser._id),
        )
        .collect(),
    ]);
    followingIds = new Set(follows.map((f) => f.followingId));
    affinityByAuthor = new Map(
      affinities.map((affinity) => [
        affinity.authorUserId as string,
        affinity.score,
      ]),
    );
  }

  const activities = await ctx.db
    .query("activities")
    .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
    .filter(notDeleted)
    .order("desc")
    .take(candidateLimit);

  const activityIds = new Set(activities.map((a) => a._id as string));

  // Load tags for the current user to inject tagged activities into the feed
  let taggedActivityMap: Map<string, { createdAt: number }> | null = null;
  if (currentUser) {
    const userTags = await ctx.db
      .query("activityTags")
      .withIndex("taggedUserChallenge", (q) =>
        q
          .eq("taggedUserId", currentUser._id)
          .eq("challengeId", args.challengeId),
      )
      .order("desc")
      .take(candidateLimit);

    taggedActivityMap = new Map();
    for (const tag of userTags) {
      if (tag.dismissedAt) continue; // Skip dismissed tags
      taggedActivityMap.set(tag.activityId as string, {
        createdAt: tag.createdAt,
      });
    }
  }

  // Build scored list from organic activities
  type ScoredEntry = {
    activity: Doc<"activities">;
    displayScore: number;
    repostedBy?: string;
    taggedYou?: boolean;
  };
  const scored: ScoredEntry[] = activities.map((activity) => {
    const isFollowing = followingIds
      ? followingIds.has(activity.userId as string)
      : false;
    const affinityScore = affinityByAuthor
      ? (affinityByAuthor.get(activity.userId as string) ?? 0)
      : 0;

    const ageMs = now - activity.createdAt;
    const displayScore = computeDecayedScore(
      activity.feedScore ?? 0,
      ageMs,
      isFollowing,
      affinityScore,
    );

    const taggedYou = taggedActivityMap?.has(activity._id as string) ?? false;
    return { activity, displayScore, taggedYou: taggedYou || undefined };
  });

  // Inject tagged activities that aren't already in the organic candidate set.
  if (taggedActivityMap && taggedActivityMap.size > 0) {
    for (const [actId, tagInfo] of taggedActivityMap) {
      if (activityIds.has(actId)) continue; // Already in the feed

      const activity = await ctx.db.get(actId as Id<"activities">);
      if (
        !activity ||
        activity.challengeId !== args.challengeId ||
        activity.deletedAt
      )
        continue;

      const isFollowing = followingIds
        ? followingIds.has(activity.userId as string)
        : false;
      const affinityScore = affinityByAuthor
        ? (affinityByAuthor.get(activity.userId as string) ?? 0)
        : 0;

      // Use tag creation time for freshness so tagged activities feel recent
      const ageMs = now - tagInfo.createdAt;
      const displayScore = computeDecayedScore(
        (activity.feedScore ?? 0) + FOLLOWING_BOOST, // Give tagged activities a boost similar to following
        ageMs,
        isFollowing,
        affinityScore,
      );

      scored.push({
        activity,
        displayScore,
        taggedYou: true,
      });
      activityIds.add(actId);
    }
  }

  // Inject reposts from followed users that aren't already in the candidate set.
  // Use the repost timestamp for decay so they appear fresh when reposted.
  if (followingIds && followingIds.size > 0) {
    const recentReposts = await ctx.db
      .query("reposts")
      .withIndex("challengeCreatedAt", (q) =>
        q.eq("challengeId", args.challengeId),
      )
      .order("desc")
      .take(candidateLimit);

    // Collect reposts by followed users, grouped by activity
    const repostsByActivity = new Map<
      string,
      { userId: string; createdAt: number }
    >();
    for (const repost of recentReposts) {
      const isOwnRepost = currentUser && repost.userId === currentUser._id;
      if (!isOwnRepost && !followingIds.has(repost.userId as string)) continue;
      const actId = repost.activityId as string;
      // Keep only the most recent repost per activity
      if (!repostsByActivity.has(actId)) {
        repostsByActivity.set(actId, {
          userId: repost.userId as string,
          createdAt: repost.createdAt,
        });
      }
    }

    // Look up reposter usernames in bulk
    const reposterNames = new Map<string, string>();
    for (const [, repost] of repostsByActivity) {
      if (!reposterNames.has(repost.userId)) {
        const reposter = await ctx.db.get(repost.userId as Id<"users">);
        if (reposter) reposterNames.set(repost.userId, reposter.username);
      }
    }

    // Annotate existing organic entries or add new ones for older activities
    for (const [actId, repost] of repostsByActivity) {
      const repostedBy = reposterNames.get(repost.userId);
      const existingIdx = scored.findIndex((s) => s.activity._id === actId);

      if (existingIdx !== -1) {
        // Activity already in feed — annotate it and boost score using repost time
        scored[existingIdx].repostedBy = repostedBy;
        const ageMs = now - repost.createdAt;
        const boostedScore = computeDecayedScore(
          scored[existingIdx].activity.feedScore ?? 0,
          ageMs,
          true,
          0,
        );
        scored[existingIdx].displayScore = Math.max(
          scored[existingIdx].displayScore,
          boostedScore,
        );
      } else {
        // Activity not in organic set — fetch and add it
        const activity = await ctx.db.get(actId as Id<"activities">);
        if (
          !activity ||
          activity.challengeId !== args.challengeId ||
          activity.deletedAt
        )
          continue;

        const ageMs = now - repost.createdAt;
        const displayScore = computeDecayedScore(
          activity.feedScore ?? 0,
          ageMs,
          true,
          0,
        );

        scored.push({
          activity,
          displayScore,
          repostedBy,
        });
        activityIds.add(actId);
      }
    }
  }

  const hidden = await hiddenUserIds(ctx, currentUser, args.challengeId);
  const visible = scored.filter(({ activity }) => !hidden.has(activity.userId));

  return {
    scored: orderForYou(visible, now),
    hidden,
    currentUser,
    followingIds,
    affinityByAuthor,
  };
}

/**
 * Lightweight ranking query: returns sorted activity entries.
 * Each card subscribes to its own data reactively via getById.
 * Includes activities reposted by people the viewer follows.
 */
export const getRankedActivityIds = query({
  args: {
    challengeId: v.id("challenges"),
    candidateLimit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (!(await canViewChallenge(ctx, args.challengeId))) return [];

    const { scored } = await rankCandidates(ctx, args);
    return scored.map((s) => {
      if (s.repostedBy || s.taggedYou) {
        return {
          id: s.activity._id,
          ...(s.repostedBy ? { repostedBy: s.repostedBy } : {}),
          ...(s.taggedYou ? { taggedYou: true } : {}),
        };
      }
      return s.activity._id;
    });
  },
});

/** Rank the same candidate pool as the web feed before loading card details. */
export const getAlgorithmicFeed = query({
  args: {
    challengeId: v.id("challenges"),
    includeEngagementCounts: v.optional(v.boolean()),
    resultLimit: v.optional(v.number()),
    includeMediaUrls: v.optional(v.boolean()),
    candidateLimit: v.optional(v.number()),
    // Skip loading card details for activities that can't appear in a story.
    storyMaxAgeMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (!(await canViewChallenge(ctx, args.challengeId))) return { page: [] };

    const includeEngagementCounts = args.includeEngagementCounts ?? true;
    const includeMediaUrls = args.includeMediaUrls ?? true;
    const { scored, hidden, currentUser, followingIds, affinityByAuthor } =
      await rankCandidates(ctx, args);
    const { storyMaxAgeMs } = args;
    const oldestStory =
      storyMaxAgeMs === undefined ? null : Date.now() - storyMaxAgeMs;
    const eligible =
      oldestStory === null
        ? scored
        : scored.filter(
            ({ activity }) =>
              activity.createdAt >= oldestStory && hasAnyMedia(activity),
          );
    const selected =
      args.resultLimit === undefined
        ? eligible
        : eligible.slice(0, Math.max(1, args.resultLimit));
    const hydratedPage = await Promise.all(
      selected.map(async ({ activity, displayScore }) => {
        const [user, activityType, userLike, activityTagDocs] =
          await Promise.all([
            ctx.db.get(activity.userId),
            ctx.db.get(activity.activityTypeId),
            currentUser
              ? ctx.db
                  .query("likes")
                  .withIndex("activityUserUnique", (q) =>
                    q
                      .eq("activityId", activity._id)
                      .eq("userId", currentUser._id),
                  )
                  .first()
              : null,
            ctx.db
              .query("activityTags")
              .withIndex("activityId", (q) => q.eq("activityId", activity._id))
              .collect(),
          ]);

        if (!user || !activityType) return null;

        // Build tag info
        const taggedUsers = await Promise.all(
          activityTagDocs.map(async (tag) => {
            const taggedUser = await ctx.db.get(tag.taggedUserId);
            if (!taggedUser) return null;
            return {
              id: taggedUser._id as string,
              username: taggedUser.username,
              name: taggedUser.name ?? null,
              relatedActivityId: tag.relatedActivityId ?? null,
            };
          }),
        ).then((arr) => arr.filter((u) => u !== null));

        const taggedYou = currentUser
          ? activityTagDocs.some(
              (tag) => tag.taggedUserId === currentUser._id && !tag.dismissedAt,
            )
          : false;

        const [allLikes, commentCount] = includeEngagementCounts
          ? await Promise.all([
              ctx.db
                .query("likes")
                .withIndex("activityId", (q) =>
                  q.eq("activityId", activity._id),
                )
                .collect(),
              countActivityComments(ctx, activity._id),
            ])
          : [
              [] as Array<{
                userId: typeof activity.userId;
                createdAt: number;
              }>,
              0,
            ];

        const likeCount = allLikes.length;

        // Fetch display info for the 2 most recent likers (for Instagram-style summary)
        const recentLikers =
          includeEngagementCounts && likeCount > 0
            ? await Promise.all(
                allLikes
                  .filter((like) => !hidden.has(like.userId))
                  .sort((a, b) => b.createdAt - a.createdAt)
                  .slice(0, 2)
                  .map(async (like) => {
                    const likerUser = await ctx.db.get(like.userId);
                    if (!likerUser) return null;
                    return {
                      id: likerUser._id as string,
                      name: likerUser.name ?? null,
                      username: likerUser.username,
                    };
                  }),
              ).then((arr) => arr.filter((u) => u !== null))
            : [];

        const mediaUrls =
          includeMediaUrls && activity.mediaIds && activity.mediaIds.length > 0
            ? (
                await Promise.all(
                  activity.mediaIds.map((storageId) =>
                    ctx.storage.getUrl(storageId),
                  ),
                )
              ).filter((url): url is string => url !== null)
            : [];

        const isFollowing = followingIds
          ? followingIds.has(activity.userId as string)
          : false;
        const affinityScore = affinityByAuthor
          ? (affinityByAuthor.get(activity.userId as string) ?? 0)
          : 0;

        return {
          activity: withoutAdminNotes(activity),
          user: {
            id: user._id,
            username: user.username,
            name: user.name,
            avatarUrl: user.avatarUrl,
            location: user.location ?? null,
          },
          activityType: {
            id: activityType._id,
            name: activityType.name,
            categoryId: activityType.categoryId,
            scoringConfig: activityType.scoringConfig,
            isNegative: activityType.isNegative,
          },
          likes: likeCount,
          comments: commentCount,
          likedByUser: userLike !== null,
          mediaUrls,
          cloudinaryPublicIds: activity.cloudinaryPublicIds ?? [],
          optimizedMediaIds: activity.optimizedMediaIds ?? [],
          recentLikers,
          taggedUsers,
          taggedYou,
          displayScore,
          affinityScore,
          affinityBoost: computeAffinityBoost(affinityScore),
          followingBoost: isFollowing ? FOLLOWING_BOOST : 0,
        };
      }),
    );

    const page = hydratedPage.filter((item) => item !== null);
    return { page };
  },
});
