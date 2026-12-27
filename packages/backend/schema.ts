import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // Users table - linked to Better Auth via email
  users: defineTable({
    username: v.string(),
    email: v.string(),
    name: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    gender: v.optional(v.union(v.literal("male"), v.literal("female"))),
    age: v.optional(v.number()), // Decade, e.g. 30 for 30s. Older rows may hold an exact age.
    location: v.optional(v.string()), // Self-entered location (e.g., "Chicago, IL")
    role: v.union(v.literal("user"), v.literal("admin")),
    // Set once the account is deleted. The row stays, without personal details,
    // because finished partner weeks and payments still refer to it.
    deletedAt: v.optional(v.number()),
    deletedAuthId: v.optional(v.string()), // Stops an old session recreating the account
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("username", ["username"])
    .index("email", ["email"])
    .index("deletedAuthId", ["deletedAuthId"]),

  // Kept apart from users, whose records other members' screens can load
  heartRateSettings: defineTable({
    userId: v.id("users"),
    maxHeartRate: v.number(),
    updatedAt: v.number(),
  }).index("userId", ["userId"]),

  // User Integrations
  userIntegrations: defineTable({
    userId: v.id("users"),
    service: v.union(v.literal("strava"), v.literal("apple_health")),
    accessToken: v.optional(v.string()),
    refreshToken: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    athleteId: v.optional(v.number()), // Strava athlete ID for webhook lookups
    webhookSubscriptionId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    revoked: v.boolean(),
  })
    .index("userId", ["userId"])
    .index("athleteId", ["athleteId"]),

  // Challenges
  challenges: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    creatorId: v.id("users"),
    startDate: v.union(v.string(), v.number()),
    endDate: v.union(v.string(), v.number()),
    streakMinPoints: v.number(),
    durationDays: v.number(),
    weekCalcMethod: v.string(),
    autoFlagRules: v.optional(v.any()),
    // Welcome content
    welcomeVideoUrl: v.optional(v.string()), // YouTube/Vimeo embed URL
    welcomeMessage: v.optional(v.string()), // Rich text welcome message
    // Visibility
    visibility: v.optional(v.union(v.literal("public"), v.literal("private"))),
    // Announcement
    announcement: v.optional(v.string()), // Current announcement text
    announcementUpdatedAt: v.optional(v.number()), // When announcement was last changed
    // Gender collection
    allowGenderEdit: v.optional(v.boolean()), // Admin can enable gender editing for participants
    wrappedEnabled: v.optional(v.boolean()), // Show end-of-challenge Wrapped summary to participants
    // Day number (1-indexed) when the Final Days window begins (e.g. 29 = days 29–end)
    // Used to re-show availableInFinalDays activities. Defaults to durationDays - 1.
    finalDaysStart: v.optional(v.number()),
    // When set, the challenge is locked — no new activities can be logged
    finishedAt: v.optional(v.number()),
    // Configured winners: array of { userId, placement, label? }
    // Supports ties (multiple entries with same placement, e.g. T-1)
    winners: v.optional(
      v.array(
        v.object({
          userId: v.id("users"),
          placement: v.number(), // 1, 2, 3, etc. Ties share the same number
          label: v.optional(v.string()), // e.g. "Co-Champion"
        }),
      ),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("creatorId", ["creatorId"]),

  // Activity Types
  activityTypes: defineTable({
    challengeId: v.id("challenges"),
    templateId: v.optional(v.id("templateActivityTypes")),
    name: v.string(),
    description: v.optional(v.string()),
    scoringConfig: v.any(),
    contributesToStreak: v.boolean(),
    isNegative: v.boolean(),
    categoryId: v.optional(v.id("categories")),
    // Semantic classification orthogonal to categoryId (which drives Category Leader leaderboard).
    // core = standard fitness activities, special = special workouts (streak-eligible, not in category leaderboard),
    // bonus = system-awarded or non-competitive bonuses (not streak-eligible), penalty = negative-scoring
    kind: v.optional(
      v.union(
        v.literal("core"),
        v.literal("special"),
        v.literal("bonus"),
        v.literal("penalty"),
      ),
    ),
    // Threshold bonuses - auto-apply bonus points when metrics exceed thresholds
    bonusThresholds: v.optional(
      v.array(
        v.object({
          metric: v.string(), // e.g., "distance_miles", "distance_km", "duration_minutes"
          threshold: v.number(), // e.g., 26.2 for marathon
          bonusPoints: v.number(), // bonus points to award
          description: v.string(), // e.g., "Marathon bonus"
        })
      )
    ),
    // Frequency limits for one-time or limited bonuses
    maxPerChallenge: v.optional(v.number()), // e.g., 1 for one-time bonuses
    // Time restrictions - which weeks this activity type is valid
    validWeeks: v.optional(v.array(v.number())), // e.g., [3] for week 3 only
    // Display order within its category (lower = first)
    sortOrder: v.optional(v.number()),
    // Global display order in the activity logging menu (lower = first, default 0)
    displayOrder: v.optional(v.number()),
    // When true, this activity reappears in the logging menu during the Final Days
    // even if its validWeeks window has passed
    availableInFinalDays: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"])
    .index("templateId", ["templateId"])
    .index("categoryId", ["categoryId"]),

  // Bonus Rules
  bonusRules: defineTable({
    challengeId: v.id("challenges"),
    description: v.string(),
    conditionConfig: v.any(),
    bonusPoints: v.number(),
    oncePerDay: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("challengeId", ["challengeId"]),

  // Integration Mappings
  integrationMappings: defineTable({
    challengeId: v.id("challenges"),
    service: v.union(v.literal("strava"), v.literal("apple_health")),
    externalType: v.string(),
    activityTypeId: v.id("activityTypes"),
    metricMapping: v.optional(v.any()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"])
    .index("activityTypeId", ["activityTypeId"]),

  // Activities
  activities: defineTable({
    userId: v.id("users"),
    challengeId: v.id("challenges"),
    activityTypeId: v.id("activityTypes"),
    loggedDate: v.number(),
    metrics: v.optional(v.any()),
    pointsEarned: v.number(),
    // Threshold bonuses that were triggered for this activity
    triggeredBonuses: v.optional(
      v.array(
        v.object({
          metric: v.string(),
          threshold: v.number(),
          bonusPoints: v.number(),
          description: v.string(),
        })
      )
    ),
    imageUrl: v.optional(v.string()), // Legacy field for backward compatibility
    mediaIds: v.optional(v.array(v.id("_storage"))), // New field for media attachments
    cloudinaryPublicIds: v.optional(v.array(v.string())), // Optimized media (Cloudinary) — legacy, kept during Cloudflare migration
    optimizedMediaIds: v.optional(v.array(v.string())), // Tagged media IDs: "cfi:<id>" for Cloudflare Images, "cfs:<uid>" for Cloudflare Stream
    pendingMediaCount: v.optional(v.number()), // Photos expected from Strava but not yet available
    stravaMediaDismissed: v.optional(v.boolean()), // User explicitly removed Strava-imported media; sync should not restore it
    notes: v.optional(v.string()),
    flagged: v.boolean(),
    flaggedAt: v.optional(v.number()),
    flaggedReason: v.optional(v.string()),
    adminComment: v.optional(v.string()),
    adminCommentVisibility: v.union(
      v.literal("internal"),
      v.literal("participant"),
    ),
    resolutionStatus: v.union(
      v.literal("pending"),
      v.literal("resolved"),
    ),
    resolutionNotes: v.optional(v.string()),
    resolvedAt: v.optional(v.number()),
    resolvedById: v.optional(v.id("users")),
    // Local time & location context
    localTime: v.optional(v.string()), // "HH:MM" from user's local clock or Strava start_date_local
    timezone: v.optional(v.string()), // IANA timezone (e.g., "America/Chicago")
    locationCity: v.optional(v.string()),
    locationState: v.optional(v.string()),
    locationCountry: v.optional(v.string()),
    startLatlng: v.optional(v.array(v.number())), // [lat, lng] from Strava
    source: v.union(
      v.literal("manual"),
      v.literal("strava"),
      v.literal("apple_health"),
      v.literal("mini_game"),
      v.literal("category_leader"),
    ),
    externalId: v.optional(v.string()),
    externalData: v.optional(v.any()),
    deletedAt: v.optional(v.number()),
    deletedById: v.optional(v.id("users")),
    deletedReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    // Denormalized repost count for feed scoring
    repostCount: v.optional(v.number()),
    // Algorithmic feed score (content + engagement, no personalization/decay)
    feedScore: v.optional(v.number()),
    // Time-bucketed feed rank: dayBucket * 100 + clamp(feedScore, 0, 99)
    feedRank: v.optional(v.number()),
  })
    .index("userId", ["userId"])
    .index("challengeId", ["challengeId"])
    .index("activityTypeId", ["activityTypeId"])
    .index("resolvedById", ["resolvedById"])
    .index("challengeAuthor", ["challengeId", "userId"])
    .index("challengeLoggedDate", ["challengeId", "loggedDate"])
    .index("externalUnique", ["userId", "challengeId", "externalId"])
    .index("by_user_challenge_date", ["userId", "challengeId", "loggedDate"])
    .index("challengeFlagged", ["challengeId", "flagged"])
    .index("challengeFlaggedAt", ["challengeId", "flaggedAt"])
    .index("sourceExternalId", ["source", "externalId"])
    .index("challengeFeedScore", ["challengeId", "feedScore"])
    .index("challengeFeedRank", ["challengeId", "feedRank"]),

  // Flags
  flags: defineTable({
    activityId: v.id("activities"),
    flaggerUserId: v.id("users"),
    reason: v.string(),
    resolved: v.boolean(),
    createdAt: v.number(),
  })
    .index("activityId", ["activityId"])
    .index("flaggerUserId", ["flaggerUserId"]),

  // Activity Flag History
  activityFlagHistory: defineTable({
    activityId: v.id("activities"),
    actorId: v.id("users"),
    actionType: v.union(
      v.literal("flagged"),
      v.literal("comment"),
      v.literal("resolution"),
      v.literal("edit"),
    ),
    payload: v.optional(v.any()),
    createdAt: v.number(),
  })
    .index("activityId", ["activityId"])
    .index("actorId", ["actorId"]),

  // Likes
  likes: defineTable({
    activityId: v.id("activities"),
    userId: v.id("users"),
    createdAt: v.number(),
  })
    .index("activityId", ["activityId"])
    .index("userId", ["userId"])
    .index("activityUserUnique", ["activityId", "userId"])
    .index("createdAt", ["createdAt"]),

  // Comments (polymorphic — activity, feedback, or flagged_activity)
  comments: defineTable({
    parentType: v.optional(v.union(
      v.literal("activity"),
      v.literal("feedback"),
      v.literal("flagged_activity"),
    )),
    activityId: v.optional(v.id("activities")),
    feedbackId: v.optional(v.id("feedback")),
    userId: v.id("users"),
    content: v.string(),
    // Only for flagged_activity comments
    visibility: v.optional(v.union(v.literal("internal"), v.literal("participant"))),
    createdAt: v.number(),
    updatedAt: v.number(),
    deletedAt: v.optional(v.number()),
  })
    .index("activityId", ["activityId", "createdAt"])
    .index("activityIdByType", ["activityId", "parentType", "createdAt"])
    .index("feedbackId", ["feedbackId", "createdAt"])
    .index("userId", ["userId"])
    .index("createdAt", ["createdAt"]),

  // Comment Likes
  commentLikes: defineTable({
    commentId: v.id("comments"),
    userId: v.id("users"),
    createdAt: v.number(),
  })
    .index("commentId", ["commentId"])
    .index("userId", ["userId"])
    .index("commentUserUnique", ["commentId", "userId"]),

  // Challenge feedback / bug reports
  feedback: defineTable({
    challengeId: v.id("challenges"),
    userId: v.id("users"),
    type: v.union(
      v.literal("bug"),
      v.literal("question"),
      v.literal("idea"),
      v.literal("other"),
      v.literal("report")
    ),
    title: v.optional(v.string()),
    description: v.string(),
    reportedUserId: v.optional(v.id("users")), // Never shown to this person, even an admin
    status: v.union(v.literal("open"), v.literal("fixed")),
    adminResponse: v.optional(v.string()),
    respondedAt: v.optional(v.number()),
    respondedById: v.optional(v.id("users")),
    fixedAt: v.optional(v.number()),
    fixedById: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"])
    .index("challengeStatus", ["challengeId", "status"])
    .index("userId", ["userId"])
    .index("reportedUserId", ["reportedUserId"]),

  // Challenge-scoped user affinity graph for feed personalization.
  userAffinities: defineTable({
    challengeId: v.id("challenges"),
    viewerUserId: v.id("users"),
    authorUserId: v.id("users"),
    score: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeViewer", ["challengeId", "viewerUserId"])
    .index("challengeViewerScore", ["challengeId", "viewerUserId", "score"])
    .index("challengeViewerAuthor", ["challengeId", "viewerUserId", "authorUserId"]),

  // Global watermarks for cron-based affinity processing.
  affinityProcessingState: defineTable({
    scope: v.literal("global"),
    lastLikesAt: v.number(),
    lastCommentsAt: v.number(),
    updatedAt: v.number(),
  }).index("scope", ["scope"]),

  // User Challenges (Participations)
  userChallenges: defineTable({
    userId: v.id("users"),
    challengeId: v.id("challenges"),
    role: v.optional(v.union(v.literal("member"), v.literal("admin"))), // Challenge-specific role
    joinedAt: v.number(),
    invitedByUserId: v.optional(v.id("users")),
    totalPoints: v.number(),
    streakBonusPoints: v.optional(v.number()),
    currentStreak: v.number(),
    lastStreakDay: v.optional(v.number()),
    modifierFactor: v.number(),
    paymentStatus: v.union(
      v.literal("unpaid"),
      v.literal("pending"),
      v.literal("paid"),
      v.literal("failed"),
    ),
    paymentReceivedAt: v.optional(v.number()),
    paymentReference: v.optional(v.string()),
    dismissedAnnouncementAt: v.optional(v.number()), // When user dismissed the announcement
    inviteCount: v.optional(v.number()), // Number of people who joined via this user's invite
    leftAt: v.optional(v.number()), // When user left or was removed from the challenge
    updatedAt: v.number(),
  })
    .index("userId", ["userId"])
    .index("challengeId", ["challengeId"])
    .index("invitedByUserId", ["invitedByUserId"])
    .index("userChallengeUnique", ["userId", "challengeId"]),

  // Categories
  categories: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    sortOrder: v.optional(v.number()),
    // Whether this category appears on the Category Leader leaderboard
    showInCategoryLeaderboard: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("name", ["name"]),

  // Template Activity Types
  templateActivityTypes: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    scoringConfig: v.any(),
    contributesToStreak: v.boolean(),
    isNegative: v.boolean(),
    categoryId: v.id("categories"),
    kind: v.optional(
      v.union(
        v.literal("core"),
        v.literal("special"),
        v.literal("bonus"),
        v.literal("penalty"),
      ),
    ),
    bonusThresholds: v.optional(
      v.array(
        v.object({
          metric: v.string(),
          threshold: v.number(),
          bonusPoints: v.number(),
          description: v.string(),
        })
      )
    ),
    // Frequency limits for one-time or limited bonuses
    maxPerChallenge: v.optional(v.number()),
    // Time restrictions - which weeks this activity type is valid
    validWeeks: v.optional(v.array(v.number())),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("categoryId", ["categoryId"]),

  // Notifications
  notifications: defineTable({
    userId: v.id("users"),
    actorId: v.id("users"),
    type: v.string(),
    data: v.optional(v.any()),
    readAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("userId", ["userId"])
    .index("userReadAt", ["userId", "readAt"])
    .index("actorId", ["actorId"]),

  // Follows (user follow relationships)
  follows: defineTable({
    followerId: v.id("users"), // The user who is following
    followingId: v.id("users"), // The user being followed
    createdAt: v.number(),
  })
    .index("followerId", ["followerId"])
    .index("followingId", ["followingId"])
    .index("followerFollowing", ["followerId", "followingId"]),

  // Blocks (neither person sees the other's posts)
  blocks: defineTable({
    blockerId: v.id("users"),
    blockedId: v.id("users"),
    createdAt: v.number(),
  })
    .index("blockerBlocked", ["blockerId", "blockedId"])
    .index("blockedId", ["blockedId"]),

  // Pokes (lightweight user interactions, precursor to chat)
  pokes: defineTable({
    pokerId: v.id("users"),
    pokedId: v.id("users"),
    challengeId: v.id("challenges"),
    createdAt: v.number(),
  })
    .index("pokerPokedChallenge", ["pokerId", "pokedId", "challengeId"])
    .index("pokedId", ["pokedId"]),

  // Mini Games
  miniGames: defineTable({
    challengeId: v.id("challenges"),
    type: v.union(
      v.literal("partner_week"),
      v.literal("hunt_week"),
      v.literal("pr_week"),
    ),
    name: v.string(),
    startsAt: v.number(),
    endsAt: v.number(),
    status: v.union(
      v.literal("draft"),
      v.literal("active"),
      v.literal("calculating"),
      v.literal("completed"),
    ),
    config: v.any(), // Game-specific config (bonus percentages, point values, etc.)
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"])
    .index("status", ["status"])
    .index("challengeStatus", ["challengeId", "status"]),

  // Mini Game Participants
  miniGameParticipants: defineTable({
    miniGameId: v.id("miniGames"),
    userId: v.id("users"),
    initialState: v.any(), // Snapshot at game start (rank, points, dailyPr, etc.)
    partnerUserId: v.optional(v.id("users")), // For partner_week
    preyUserId: v.optional(v.id("users")), // For hunt_week - who they're hunting
    hunterUserId: v.optional(v.id("users")), // For hunt_week - who's hunting them
    finalState: v.optional(v.any()), // Snapshot at game end
    bonusPoints: v.optional(v.number()), // Calculated bonus
    outcome: v.optional(v.any()), // Game-specific results (caughtPrey, wasCaught, hitPr, etc.)
    bonusActivityId: v.optional(v.id("activities")), // Reference to awarded bonus activity
    createdAt: v.number(),
  })
    .index("miniGameId", ["miniGameId"])
    .index("userId", ["userId"])
    .index("miniGameUser", ["miniGameId", "userId"]),

  // Achievements - combination bonuses for completing multiple qualifying activities
  achievements: defineTable({
    challengeId: v.id("challenges"),
    name: v.string(), // e.g., "Marathon Club"
    description: v.string(), // e.g., "Complete 3 marathon-length activities"
    bonusPoints: v.number(),
    criteria: v.union(
      // Count-based: N activities of matching types where metric >= threshold (EXISTING behavior)
      // criteriaType is optional for backward compatibility with records created before this field existed
      v.object({
        criteriaType: v.optional(v.literal("count")),
        activityTypeIds: v.array(v.id("activityTypes")),
        metric: v.string(),
        threshold: v.number(),
        requiredCount: v.number(),
      }),
      // Cumulative: Sum of a metric across matching activity types >= threshold
      // unitConversions is an optional map of activityTypeId -> conversion factor
      // e.g., for Rowing (logged in km) toward a distance_miles threshold: { rowingTypeId: 0.621371 }
      v.object({
        criteriaType: v.literal("cumulative"),
        activityTypeIds: v.array(v.id("activityTypes")),
        metric: v.string(),
        threshold: v.number(),
        unitConversions: v.optional(v.record(v.string(), v.number())),
      }),
      // Distinct types: Complete at least 1 activity from N different types in the list
      v.object({
        criteriaType: v.literal("distinct_types"),
        activityTypeIds: v.array(v.id("activityTypes")),
        requiredCount: v.number(),
      }),
      // One of each: Complete at least 1 activity from EVERY type in the list
      v.object({
        criteriaType: v.literal("one_of_each"),
        activityTypeIds: v.array(v.id("activityTypes")),
      }),
      // All activity-type thresholds: each specific activity type must satisfy its own threshold
      v.object({
        criteriaType: v.literal("all_activity_type_thresholds"),
        requirements: v.array(
          v.object({
            activityTypeId: v.id("activityTypes"),
            metric: v.string(),
            threshold: v.number(),
          })
        ),
      }),
      // N-of thresholds: at least requiredCount of the per-type thresholds must be met
      // e.g., "Complete any 3 of: Run 26.2mi, Cycle 112mi, Swim 2.4mi, Row 42.2km"
      v.object({
        criteriaType: v.literal("n_of_thresholds"),
        requiredCount: v.number(),
        requirements: v.array(
          v.object({
            activityTypeId: v.id("activityTypes"),
            metric: v.string(),
            threshold: v.number(),
          })
        ),
      }),
      // Streak: user's currentStreak on their participation >= requiredDays
      v.object({
        criteriaType: v.literal("streak"),
        requiredDays: v.number(),
      }),
    ),
    frequency: v.union(
      v.literal("once_per_challenge"),
      v.literal("once_per_week"),
      v.literal("unlimited")
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"]),

  // User Achievements - tracks which users have earned which achievements
  userAchievements: defineTable({
    challengeId: v.id("challenges"),
    userId: v.id("users"),
    achievementId: v.id("achievements"),
    earnedAt: v.number(),
    qualifyingActivityIds: v.array(v.id("activities")), // The activities that qualified
    bonusActivityId: v.optional(v.id("activities")), // Reference to the bonus activity created
  })
    .index("challengeId", ["challengeId"])
    .index("userId", ["userId"])
    .index("achievementId", ["achievementId"])
    .index("userAchievement", ["userId", "achievementId"]),

  // Badge definitions per challenge
  badges: defineTable({
    challengeId: v.id("challenges"),
    name: v.string(),
    description: v.optional(v.string()),
    imagePublicId: v.optional(v.string()), // Cloudinary public ID for custom image
    icon: v.optional(v.string()), // Fallback icon name (e.g., "star", "flame", "trophy")
    achievementId: v.optional(v.id("achievements")), // Auto-award when this achievement is earned
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"])
    .index("achievementId", ["achievementId"]),

  // User Badges - tracks which users have earned which badges
  userBadges: defineTable({
    challengeId: v.id("challenges"),
    userId: v.id("users"),
    badgeId: v.id("badges"),
    awardedAt: v.number(),
    awardedBy: v.optional(v.id("users")), // Admin who awarded; absent if auto from achievement
  })
    .index("challengeId", ["challengeId"])
    .index("userId", ["userId"])
    .index("badgeId", ["badgeId"])
    .index("userBadge", ["userId", "badgeId"]),

  // Workspaces
  workspaces: defineTable({
    name: v.string(),
    slug: v.string(),
    description: v.optional(v.string()),
    ownerId: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("slug", ["slug"])
    .index("ownerId", ["ownerId"]),

  // Memberships
  memberships: defineTable({
    userId: v.id("users"),
    workspaceId: v.id("workspaces"),
    role: v.union(
      v.literal("owner"),
      v.literal("admin"),
      v.literal("member"),
      v.literal("viewer"),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("userId", ["userId"])
    .index("workspaceId", ["workspaceId"])
    .index("userWorkspaceUnique", ["userId", "workspaceId"]),

  // Invitations
  invitations: defineTable({
    workspaceId: v.id("workspaces"),
    email: v.string(),
    role: v.union(
      v.literal("owner"),
      v.literal("admin"),
      v.literal("member"),
      v.literal("viewer"),
    ),
    invitedById: v.optional(v.id("users")),
    invitedUserId: v.optional(v.id("users")),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("declined"),
      v.literal("expired"),
    ),
    token: v.string(),
    expiresAt: v.number(),
    acceptedAt: v.optional(v.number()),
    declinedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("workspaceId", ["workspaceId"])
    .index("email", ["email"])
    .index("token", ["token"])
    .index("invitedById", ["invitedById"])
    .index("invitedUserId", ["invitedUserId"]),

  // API Keys - user-scoped keys for HTTP API / CLI / MCP access
  apiKeys: defineTable({
    userId: v.id("users"),
    keyHash: v.string(), // SHA-256 hash of the raw API key
    keyPrefix: v.string(), // First 8 chars for display (e.g., "mf_a1b2c3d4...")
    rawKey: v.optional(v.string()), // Full key for display in UI
    name: v.string(), // User-assigned label (e.g., "CLI", "MCP Server")
    lastUsedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("userId", ["userId"])
    .index("keyHash", ["keyHash"]),

  // Challenge Invites - personal invite codes per user per challenge
  challengeInvites: defineTable({
    challengeId: v.id("challenges"),
    userId: v.id("users"),
    code: v.string(), // Short alphanumeric invite code
    createdAt: v.number(),
  })
    .index("code", ["code"])
    .index("userChallengeUnique", ["userId", "challengeId"]),

  // Email Sequences - email templates per challenge
  emailSequences: defineTable({
    challengeId: v.id("challenges"),
    name: v.string(),
    subject: v.string(),
    body: v.string(), // HTML content (compiled from bodySource if markdown)
    bodySource: v.optional(v.string()), // Original markdown source
    trigger: v.union(
      v.literal("manual"), // Admin manually triggers
      v.literal("on_signup"), // Auto-send when user joins challenge
    ),
    enabled: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"])
    .index("challengeTrigger", ["challengeId", "trigger"]),

  // Challenge Payment Config - Stripe settings per challenge
  challengePaymentConfig: defineTable({
    challengeId: v.id("challenges"),
    // Live keys
    stripeSecretKey: v.optional(v.string()), // Encrypted
    stripePublishableKey: v.optional(v.string()),
    // Test keys
    stripeTestSecretKey: v.optional(v.string()), // Encrypted
    stripeTestPublishableKey: v.optional(v.string()),
    // Settings
    testMode: v.boolean(),
    priceInCents: v.number(),
    currency: v.string(), // e.g., "usd"
    // Webhook secret for verifying Stripe webhooks
    stripeWebhookSecret: v.optional(v.string()), // Encrypted
    stripeTestWebhookSecret: v.optional(v.string()), // Encrypted
    // Donation mode: user can pay more than the minimum
    allowCustomAmount: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("challengeId", ["challengeId"]),

  // Payment Records - individual payment transactions
  paymentRecords: defineTable({
    challengeId: v.id("challenges"),
    userId: v.id("users"),
    userChallengeId: v.optional(v.id("userChallenges")),
    stripeCheckoutSessionId: v.string(),
    stripePaymentIntentId: v.optional(v.string()),
    amountInCents: v.number(),
    // Total given back so far. A refunded payment stays "completed" and its
    // owner stays "paid", so nobody is asked to pay again.
    refundedAmountInCents: v.optional(v.number()),
    currency: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("refunded"),
    ),
    stripeCustomerId: v.optional(v.string()),
    stripeCustomerEmail: v.optional(v.string()),
    failureReason: v.optional(v.string()),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"])
    .index("userId", ["userId"])
    .index("userChallengeId", ["userChallengeId"])
    .index("stripeCheckoutSessionId", ["stripeCheckoutSessionId"])
    .index("stripePaymentIntentId", ["stripePaymentIntentId"]),

  // Webhook Payloads - raw webhook payloads for reprocessing
  webhookPayloads: defineTable({
    service: v.union(v.literal("strava"), v.literal("stripe")),
    eventType: v.string(), // e.g., "activity.create", "activity.update", "activity.delete"
    payload: v.any(), // Raw webhook body
    status: v.union(
      v.literal("received"),
      v.literal("processing"),
      v.literal("completed"),
      v.literal("failed"),
    ),
    error: v.optional(v.string()), // Error message if failed
    processingResult: v.optional(v.any()), // Result metadata from processing
    processedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("status", ["status"])
    .index("service", ["service"])
    .index("serviceStatus", ["service", "status"]),

  // Forum Posts - per-challenge discussion threads
  forumPosts: defineTable({
    challengeId: v.id("challenges"),
    userId: v.id("users"),
    title: v.optional(v.string()), // Only top-level posts have titles
    content: v.string(),
    parentPostId: v.optional(v.id("forumPosts")), // null = top-level, set = reply
    isPinned: v.boolean(),
    deletedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"])
    .index("parentPostId", ["parentPostId"])
    .index("userId", ["userId"])
    .index("challengePinned", ["challengeId", "isPinned"]),

  // Forum Post Upvotes
  forumPostUpvotes: defineTable({
    postId: v.id("forumPosts"),
    userId: v.id("users"),
    createdAt: v.number(),
  })
    .index("postId", ["postId"])
    .index("userId", ["userId"])
    .index("postUserUnique", ["postId", "userId"]),

  // Category Points - pre-aggregated per-user totals per category, maintained
  // incrementally by all activity write paths. Used by getCumulativeCategoryLeaderboard
  // to avoid full challenge scans that hit Convex's read-bytes limit.
  categoryPoints: defineTable({
    challengeId: v.id("challenges"),
    userId: v.id("users"),
    categoryId: v.id("categories"),
    totalPoints: v.number(),
    totalMetricValue: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("challengeUserCategory", ["challengeId", "userId", "categoryId"])
    .index("challengeCategory", ["challengeId", "categoryId"]),

  // Weekly Category Points - pre-aggregated per-user per-week totals per category.
  // Mirrors categoryPoints but scoped to a challenge week. Used by
  // getWeeklyCategoryLeaderboard to avoid reading bloated activity documents.
  weeklyCategoryPoints: defineTable({
    challengeId: v.id("challenges"),
    userId: v.id("users"),
    categoryId: v.id("categories"),
    weekNumber: v.number(),
    totalPoints: v.number(),
    totalMetricValue: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("challengeUserCategoryWeek", [
      "challengeId",
      "userId",
      "categoryId",
      "weekNumber",
    ])
    .index("weekCategory", ["challengeId", "weekNumber", "categoryId"]),

  // Reposts - user reposts of activities (shows in reposter's feed)
  reposts: defineTable({
    userId: v.id("users"), // The user who reposted
    activityId: v.id("activities"), // The original activity
    challengeId: v.id("challenges"), // Challenge context
    createdAt: v.number(),
  })
    .index("activityId", ["activityId"])
    .index("userId", ["userId"])
    .index("activityUserUnique", ["activityId", "userId"])
    .index("challengeCreatedAt", ["challengeId", "createdAt"]),

  // Activity Tags - tracks users tagged in activities for feed presence
  activityTags: defineTable({
    activityId: v.id("activities"),
    taggedUserId: v.id("users"),
    challengeId: v.id("challenges"),
    dismissedAt: v.optional(v.number()), // When the tagged user removed it from their feed
    relatedActivityId: v.optional(v.id("activities")), // Tagged user's own matching activity (set by background job)
    createdAt: v.number(),
  })
    .index("activityId", ["activityId"])
    .index("taggedUserChallenge", ["taggedUserId", "challengeId", "createdAt"])
    .index("activityTaggedUser", ["activityId", "taggedUserId"]),

  // Activity External Data - companion table for large external payloads
  // (e.g. raw Strava API responses). Keeps the activities table lightweight
  // so queries that scan many activities don't hit Convex's read-bytes limit.
  activityExternalData: defineTable({
    activityId: v.id("activities"),
    externalData: v.any(),
  }).index("activityId", ["activityId"]),

  // Email Sends - tracking sent emails
  emailSends: defineTable({
    emailSequenceId: v.id("emailSequences"),
    userId: v.id("users"),
    challengeId: v.id("challenges"),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("failed"),
    ),
    sentAt: v.optional(v.number()),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("emailSequenceId", ["emailSequenceId"])
    .index("userId", ["userId"])
    .index("challengeId", ["challengeId"])
    .index("userSequence", ["userId", "emailSequenceId"]),

  // Exports - tracks CSV export jobs
  exports: defineTable({
    challengeId: v.id("challenges"),
    requestedById: v.id("users"),
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("completed"),
      v.literal("failed"),
    ),
    storageId: v.optional(v.id("_storage")),
    totalRows: v.optional(v.number()),
    error: v.optional(v.string()),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("challengeId", ["challengeId"])
    .index("requestedById", ["requestedById"]),

  // Push Devices - opt-in native iOS APNs registrations per user/device
  pushDevices: defineTable({
    userId: v.id("users"),
    platform: v.literal("ios"),
    environment: v.union(v.literal("sandbox"), v.literal("production")),
    bundleId: v.string(),
    deviceId: v.string(),
    token: v.string(),
    enabled: v.boolean(),
    disabledReason: v.optional(v.string()),
    disabledAt: v.optional(v.number()),
    lastSeenAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("userId", ["userId"])
    .index("userIdEnabled", ["userId", "enabled"])
    .index("tokenEnvironment", ["token", "environment"])
    .index("deviceIdEnvironment", ["deviceId", "environment"])
    .index("deviceIdUserId", ["deviceId", "userId"]),

  // Push Deliveries - idempotency and delivery ledger per (notification, device)
  pushDeliveries: defineTable({
    notificationId: v.id("notifications"),
    deviceId: v.id("pushDevices"),
    userId: v.id("users"),
    environment: v.union(v.literal("sandbox"), v.literal("production")),
    apnsId: v.string(),
    status: v.union(
      v.literal("sending"),
      v.literal("sent"),
      v.literal("skipped_unconfigured"),
      v.literal("invalid_token"),
      v.literal("failed"),
    ),
    httpStatus: v.optional(v.number()),
    apnsReason: v.optional(v.string()),
    sentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("notificationDevice", ["notificationId", "deviceId"])
    .index("notificationId", ["notificationId"])
    .index("userId", ["userId"]),
});
