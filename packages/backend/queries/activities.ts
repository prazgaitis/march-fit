import type { Id, Doc } from "../_generated/dataModel";
import { mobileContext } from "../lib/mobile";
import { internalQuery, query } from "../_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { getCurrentUser } from "../lib/ids";
import { notDeleted } from "../lib/activityFilters";
import { hasAnyMedia } from "../lib/activityMedia";
import { calculateFinalActivityScore } from "../lib/scoring";
import { dateOnlyToUtcMs, normalizeDateOnlyInput } from "../lib/dateOnly";

/**
 * Get a single activity by ID with all related data
 */
export const getById = query({
  args: {
    activityId: v.id("activities"),
  },
  handler: async (ctx, args) => {
    const activity = await ctx.db.get(args.activityId);
    if (!activity || activity.deletedAt) {
      return null;
    }

    const [user, activityType, challenge, allLikes, commentCount, currentUser, externalDataRecord, activityTagDocs] = await Promise.all([
      ctx.db.get(activity.userId),
      ctx.db.get(activity.activityTypeId),
      ctx.db.get(activity.challengeId),
      ctx.db
        .query("likes")
        .withIndex("activityId", (q) => q.eq("activityId", activity._id))
        .collect(),
      ctx.db
        .query("comments")
        .withIndex("activityId", (q) => q.eq("activityId", activity._id))
        .collect()
        .then((comments) => comments.length),
      getCurrentUser(ctx),
      ctx.db
        .query("activityExternalData")
        .withIndex("activityId", (q) => q.eq("activityId", activity._id))
        .first(),
      ctx.db
        .query("activityTags")
        .withIndex("activityId", (q) => q.eq("activityId", activity._id))
        .collect(),
    ]);

    const likeCount = allLikes.length;

    // Fetch display info for the 2 most recent likers (for Instagram-style summary)
    const recentLikers = likeCount > 0
      ? await Promise.all(
          [...allLikes]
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

    if (!user || !activityType || !challenge) {
      return null;
    }

    // Check like and repost status
    let likedByUser = false;
    let repostedByUser = false;
    if (currentUser) {
      const [userLike, userRepost] = await Promise.all([
        ctx.db
          .query("likes")
          .withIndex("activityUserUnique", (q) =>
            q.eq("activityId", activity._id).eq("userId", currentUser._id)
          )
          .first(),
        ctx.db
          .query("reposts")
          .withIndex("activityUserUnique", (q) =>
            q.eq("activityId", activity._id).eq("userId", currentUser._id)
          )
          .first(),
      ]);
      likedByUser = userLike !== null;
      repostedByUser = userRepost !== null;
    }

    const isOwner = currentUser ? currentUser._id === activity.userId : false;
    const isAdmin = currentUser
      ? currentUser.role === "admin" || challenge.creatorId === currentUser._id
      : false;

    // Gate admin comment visibility
    let adminComment: string | null = null;
    if (activity.adminComment) {
      if (
        activity.adminCommentVisibility === "participant" ||
        isOwner ||
        isAdmin
      ) {
        adminComment = activity.adminComment;
      }
    }

    // Get media URLs in parallel instead of sequentially
    const mediaUrls =
      activity.mediaIds && activity.mediaIds.length > 0
        ? (
            await Promise.all(
              activity.mediaIds.map((storageId) => ctx.storage.getUrl(storageId))
            )
          ).filter((url): url is string => url !== null)
        : [];

    // Hydrate tag info
    const taggedUsers = await Promise.all(
      activityTagDocs.map(async (tag) => {
        const taggedUser = await ctx.db.get(tag.taggedUserId);
        if (!taggedUser) return null;
        return {
          id: taggedUser._id as string,
          username: taggedUser.username,
          name: taggedUser.name ?? null,
          relatedActivityId: tag.relatedActivityId ?? null,
          dismissedAt: tag.dismissedAt ?? null,
        };
      }),
    ).then((arr) => arr.filter((u) => u !== null));

    const taggedYou = currentUser
      ? activityTagDocs.some(
          (tag) => tag.taggedUserId === currentUser._id && !tag.dismissedAt,
        )
      : false;

    const hydratedActivity = externalDataRecord
      ? { ...activity, externalData: externalDataRecord.externalData }
      : activity;

    return {
      activity: hydratedActivity,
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
      challenge: {
        id: challenge._id,
        name: challenge.name,
      },
      likes: likeCount,
      comments: commentCount,
      reposts: activity.repostCount ?? 0,
      likedByUser,
      repostedByUser,
      mediaUrls,
      cloudinaryPublicIds: activity.cloudinaryPublicIds ?? [],
      optimizedMediaIds: activity.optimizedMediaIds ?? [],
      recentLikers,
      taggedUsers,
      taggedYou,
      adminComment,
      isOwner,
      isAdmin,
    };
  },
});

export const listByChallenge = internalQuery({
  args: {
    challengeId: v.id("challenges"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 10;
    return await ctx.db
      .query("activities")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .filter(notDeleted)
      .take(limit);
  },
});

/**
 * Get activities for a challenge (feed)
 */
export const getChallengeFeed = query({
  args: {
    challengeId: v.id("challenges"),
    followingOnly: v.optional(v.boolean()),
    userId: v.optional(v.id("users")),
    includeEngagementCounts: v.optional(v.boolean()),
    includeMediaUrls: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const includeEngagementCounts = args.includeEngagementCounts ?? true;
    const includeMediaUrls = args.includeMediaUrls ?? true;
    const authDebugEnabled =
      (process.env.AUTH_LOG_LEVEL ?? "").toUpperCase() === "DEBUG";

    // Resolve current user once (not per-item)
    const currentUser = await getCurrentUser(ctx);

    if (args.followingOnly && authDebugEnabled) {
      if (!currentUser) {
        console.warn(
          "[auth-debug] getChallengeFeed called with followingOnly=true but no authenticated user identity",
          { challengeId: args.challengeId }
        );
      } else {
        console.info(
          "[auth-debug] getChallengeFeed followingOnly request",
          { challengeId: args.challengeId, userId: currentUser._id }
        );
      }
    }

    // Get following list if filtering
    let followingIds: Set<Id<"users">> | null = null;
    if (args.followingOnly && currentUser) {
      const follows = await ctx.db
        .query("follows")
        .withIndex("followerId", (q) => q.eq("followerId", currentUser._id))
        .collect();
      followingIds = new Set(follows.map((f) => f.followingId));

      if (authDebugEnabled) {
        console.info("[auth-debug] following list resolved", {
          userId: currentUser._id,
          followingCount: followingIds.size,
        });
      }
    }

    if (args.followingOnly && !currentUser) {
      return {
        page: [],
        isDone: true,
        continueCursor: "",
      };
    }

    if (args.followingOnly && followingIds && followingIds.size === 0) {
      return {
        page: [],
        isDone: true,
        continueCursor: "",
      };
    }

    // Both indexes end in _creationTime, preserving the chronological feed.
    const author = args.userId ?? (followingIds?.size === 1 ? [...followingIds][0] : undefined);
    const activitiesTable = ctx.db.query("activities");
    let activitiesQuery = (author
      ? activitiesTable.withIndex("challengeAuthor", (q) =>
          q.eq("challengeId", args.challengeId).eq("userId", author))
      : activitiesTable.withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
    ).filter(notDeleted).order("desc");

    if (!author && followingIds) {
      const ids = [...followingIds];
      activitiesQuery = activitiesQuery.filter((q) =>
        q.or(...ids.map((id) => q.eq(q.field("userId"), id)))
      );
    }

    // Share pending reads within this page, including authors who also liked posts.
    const users = new Map<Id<"users">, Promise<Doc<"users"> | null>>();
    const types = new Map<Id<"activityTypes">, Promise<Doc<"activityTypes"> | null>>();
    function userFor(id: Id<"users">) {
      if (!users.has(id)) users.set(id, ctx.db.get(id));
      return users.get(id)!;
    }
    function typeFor(id: Id<"activityTypes">) {
      if (!types.has(id)) types.set(id, ctx.db.get(id));
      return types.get(id)!;
    }

    const activities = await activitiesQuery.paginate(args.paginationOpts);

    const page = await Promise.all(
      activities.page.map(async (activity) => {
        // Skip expensive per-item lookups early when filtering by following.
        if (
          followingIds !== null &&
          !followingIds.has(activity.userId)
        ) {
          return null;
        }

        // Core lookups per item
        const [user, activityType, userLike, userRepost] = await Promise.all([
          userFor(activity.userId),
          typeFor(activity.activityTypeId),
          currentUser && !includeEngagementCounts
            ? ctx.db
                .query("likes")
                .withIndex("activityUserUnique", (q) =>
                  q.eq("activityId", activity._id).eq("userId", currentUser._id)
                )
                .first()
            : null,
          currentUser
            ? ctx.db
                .query("reposts")
                .withIndex("activityUserUnique", (q) =>
                  q.eq("activityId", activity._id).eq("userId", currentUser._id)
                )
                .first()
            : null,
        ]);

        // Counts can be expensive in large feeds. Allow clients to opt out.
        const [allLikes, commentCount] = includeEngagementCounts
          ? await Promise.all([
              ctx.db
                .query("likes")
                .withIndex("activityId", (q) => q.eq("activityId", activity._id))
                .collect(),
              ctx.db
                .query("comments")
                .withIndex("activityId", (q) => q.eq("activityId", activity._id))
                .collect()
                .then((comments) => comments.length),
            ])
          : [[] as Array<{ userId: typeof activity.userId; createdAt: number }>, 0];

        const likeCount = allLikes.length;

        // Fetch display info for the 2 most recent likers (for Instagram-style summary)
        const recentLikers = includeEngagementCounts && likeCount > 0
          ? await Promise.all(
              [...allLikes]
                .sort((a, b) => b.createdAt - a.createdAt)
                .slice(0, 2)
                .map(async (like) => {
                  const likerUser = await userFor(like.userId);
                  if (!likerUser) return null;
                  return {
                    id: likerUser._id as string,
                    name: likerUser.name ?? null,
                    username: likerUser.username,
                  };
                }),
            ).then((arr) => arr.filter((u) => u !== null))
          : [];

        // Media URL generation can be expensive for paginated feeds.
        // Allow clients to opt out and load media lazily.
        const mediaUrls =
          includeMediaUrls && activity.mediaIds && activity.mediaIds.length > 0
            ? (
                await Promise.all(
                  activity.mediaIds.map((storageId) => ctx.storage.getUrl(storageId))
                )
              ).filter((url): url is string => url !== null)
            : [];

        return {
          activity,
          user: user
            ? {
                id: user._id,
                username: user.username,
                name: user.name,
                avatarUrl: user.avatarUrl,
                location: user.location ?? null,
              }
            : null,
          activityType: activityType
            ? {
                id: activityType._id,
                name: activityType.name,
                categoryId: activityType.categoryId,
                scoringConfig: activityType.scoringConfig,
                isNegative: activityType.isNegative,
              }
            : null,
          likes: likeCount,
          comments: commentCount,
          reposts: activity.repostCount ?? 0,
          likedByUser: includeEngagementCounts ? allLikes.some((like) => like.userId === currentUser?._id) : userLike !== null,
          repostedByUser: userRepost !== null,
          mediaUrls,
          cloudinaryPublicIds: activity.cloudinaryPublicIds ?? [],
          optimizedMediaIds: activity.optimizedMediaIds ?? [],
          recentLikers,
        };
      })
    );

    // Filter results
    let filteredPage = page.filter((item) => item !== null).filter(
      (item) => item.user !== null && item.activityType !== null
    );

    // Apply following filter if enabled
    // Note: following filter is primarily applied above before heavy lookups.

    return {
      ...activities,
      page: filteredPage,
    };
  },
});

/**
 * Preview activity points for the current user using backend scoring rules.
 * Keeps frontend estimates in sync with actual persisted scoring.
 */
export const previewScore = query({
  args: {
    challengeId: v.id("challenges"),
    activityTypeId: v.id("activityTypes"),
    loggedDate: v.string(),
    metrics: v.optional(v.any()),
    hasMedia: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user) {
      return null;
    }

    const activityType = await ctx.db.get(args.activityTypeId);
    if (!activityType || activityType.challengeId !== args.challengeId) {
      return null;
    }

    const loggedDateMs = dateOnlyToUtcMs(normalizeDateOnlyInput(args.loggedDate));
    if (!Number.isFinite(loggedDateMs)) {
      return null;
    }

    const metricsObj = (args.metrics ?? {}) as Record<string, unknown>;
    const selectedOptionalBonusesRaw = metricsObj["selectedBonuses"];
    const selectedOptionalBonuses = Array.isArray(selectedOptionalBonusesRaw)
      ? selectedOptionalBonusesRaw.filter(
          (item): item is string => typeof item === "string"
        )
      : undefined;

    let includeMediaBonus = !!args.hasMedia;
    if (includeMediaBonus) {
      const loggedDate = new Date(loggedDateMs);
      const startOfDayUtc = Date.UTC(
        loggedDate.getUTCFullYear(),
        loggedDate.getUTCMonth(),
        loggedDate.getUTCDate()
      );
      const endOfDayUtc = startOfDayUtc + 24 * 60 * 60 * 1000;

      const existingActivitiesToday = await ctx.db
        .query("activities")
        .withIndex("by_user_challenge_date", (q) =>
          q
            .eq("userId", user._id)
            .eq("challengeId", args.challengeId)
            .gte("loggedDate", startOfDayUtc)
            .lt("loggedDate", endOfDayUtc)
        )
        .filter(notDeleted)
        .collect();

      const alreadyEarnedPhotoBonus = existingActivitiesToday.some((activity) => {
        const activityHasPhotoBonus = !!activity.triggeredBonuses?.some(
          (bonus) => bonus.metric === "media"
        );
        return hasAnyMedia(activity) && activityHasPhotoBonus;
      });

      includeMediaBonus = !alreadyEarnedPhotoBonus;
    }

    const score = await calculateFinalActivityScore(
      activityType,
      {
        ctx,
        metrics: metricsObj,
        userId: user._id,
        challengeId: args.challengeId,
        loggedDate: new Date(loggedDateMs),
      },
      {
        selectedOptionalBonuses,
        includeMediaBonus,
      }
    );

    return {
      ...score,
      isNegative: activityType.isNegative,
    };
  },
});

/**
 * Get recent activities with media for a specific user in a challenge.
 * Used to power the Instagram-style story viewer on user profiles.
 */
export const getUserStories = query({
  args: {
    userId: v.id("users"),
    challengeId: v.id("challenges"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const maxItems = args.limit ?? 20;
    const currentUser = await getCurrentUser(ctx);

    // Read newest first and stop once there are enough activities with media.
    const withMedia: Doc<"activities">[] = [];
    const activities = ctx.db
      .query("activities")
      .withIndex("challengeAuthor", (q) =>
        q.eq("challengeId", args.challengeId).eq("userId", args.userId),
      )
      .filter(notDeleted)
      .order("desc");
    for await (const activity of activities) {
      if (withMedia.length >= maxItems) break;
      if (hasAnyMedia(activity)) withMedia.push(activity);
    }

    if (withMedia.length === 0) return [];

    const user = await ctx.db.get(args.userId);
    if (!user) return [];

    return Promise.all(
      withMedia.map(async (activity) => {
        const [activityType, mediaUrls, likeCount, commentCount, userLike] =
          await Promise.all([
            ctx.db.get(activity.activityTypeId),
            activity.mediaIds && activity.mediaIds.length > 0
              ? Promise.all(
                  activity.mediaIds.map((id) => ctx.storage.getUrl(id)),
                ).then((urls) => urls.filter((u): u is string => u !== null))
              : Promise.resolve([] as string[]),
            ctx.db
              .query("likes")
              .withIndex("activityId", (q) =>
                q.eq("activityId", activity._id),
              )
              .collect()
              .then((rows) => rows.length),
            ctx.db
              .query("comments")
              .withIndex("activityId", (q) =>
                q.eq("activityId", activity._id),
              )
              .collect()
              .then((rows) => rows.length),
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
          ]);

        return {
          activityId: activity._id as string,
          mediaUrls,
          cloudinaryPublicIds: activity.cloudinaryPublicIds ?? [],
          optimizedMediaIds: activity.optimizedMediaIds ?? [],
          activityType: activityType?.name ?? null,
          createdAt: activity.createdAt,
          pointsEarned: activity.pointsEarned,
          likes: likeCount,
          comments: commentCount,
          likedByUser: userLike !== null,
        };
      }),
    );
  },
});

/**
 * Get media URLs for an activity
 */
export const getMediaUrls = query({
  args: {
    activityId: v.id("activities"),
  },
  handler: async (ctx, args) => {
    const activity = await ctx.db.get(args.activityId);
    if (!activity || activity.deletedAt) {
      return { urls: [], cloudinaryPublicIds: [], optimizedMediaIds: [] };
    }

    const urls = activity.mediaIds
      ? (await Promise.all(
          activity.mediaIds.map((storageId) => ctx.storage.getUrl(storageId))
        )).filter((url): url is string => url !== null)
      : [];

    return {
      urls,
      cloudinaryPublicIds: activity.cloudinaryPublicIds ?? [],
      optimizedMediaIds: activity.optimizedMediaIds ?? [],
    };
  },
});

/**
 * Debug: Get recent activities with bonus info
 */
export const debugRecentActivities = internalQuery({
  args: {},
  handler: async (ctx) => {
    const activities = await ctx.db
      .query("activities")
      .filter(notDeleted)
      .order("desc")
      .take(10);

    const result = await Promise.all(
      activities.map(async (a) => {
        const activityType = await ctx.db.get(a.activityTypeId);
        return {
          id: a._id,
          challengeId: a.challengeId,
          pointsEarned: a.pointsEarned,
          metrics: a.metrics,
          triggeredBonuses: a.triggeredBonuses,
          activityTypeName: activityType?.name,
          activityTypeBonusThresholds: (activityType as any)?.bonusThresholds,
          createdAt: a.createdAt,
        };
      })
    );

    return result;
  },
});

/**
 * Debug: Check user roles and challenge ownership
 */
export const debugUsers = internalQuery({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const challenges = await ctx.db.query("challenges").collect();

    return {
      users: users.map((u) => ({
        id: u._id,
        email: u.email,
        name: u.name,
        role: u.role,
      })),
      challenges: challenges.map((c) => ({
        id: c._id,
        name: c.name,
        creatorId: c.creatorId,
      })),
    };
  },
});

/**
 * Debug: Get achievements and user achievements
 */
export const debugAchievements = internalQuery({
  args: {},
  handler: async (ctx) => {
    const achievements = await ctx.db.query("achievements").collect();
    const userAchievements = await ctx.db.query("userAchievements").collect();

    return {
      achievements: achievements.map((a) => ({
        id: a._id,
        challengeId: a.challengeId,
        name: a.name,
        criteria: a.criteria,
        bonusPoints: a.bonusPoints,
        frequency: a.frequency,
      })),
      userAchievements: userAchievements.map((ua) => ({
        id: ua._id,
        achievementId: ua.achievementId,
        userId: ua.userId,
        earnedAt: ua.earnedAt,
      })),
    };
  },
});

export const currentMobileChallenge = query({
  args: { today: v.string() },
  handler: (ctx, { today }) => mobileContext(ctx, today),
});
