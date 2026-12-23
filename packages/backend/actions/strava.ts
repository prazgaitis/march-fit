"use node";

import { action, internalAction } from "../_generated/server";
import { api, internal } from "../_generated/api";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { coerceDateOnlyToString, parseDateOnlyToUtcMs } from "../lib/dateOnly";
import { applyActivityPointSign } from "../lib/scoring";
import {
  findPotentialDuplicates,
  type StravaActivityForDuplicateCheck,
  type CandidateActivity,
  type DuplicateMatch,
} from "../lib/duplicateDetection";
import {
  uploadBlobToCloudflareImages,
  uploadBlobToCloudflareStream,
} from "../lib/cloudflareApi";

/**
 * Fetch all photo URLs for a Strava activity using the photos endpoint.
 * Falls back to the primary photo from the activity detail if the endpoint fails.
 */
export async function httpFetchStravaActivityPhotos(
  accessToken: string,
  activityId: number,
  primaryPhotoUrl: string | null,
): Promise<string[]> {
  try {
    const response = await fetch(
      `https://www.strava.com/api/v3/activities/${activityId}/photos?size=2048&photo_sources=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (response.ok) {
      const photos = (await response.json()) as Array<{
        urls?: Record<string, string>;
        unique_id?: string;
      }>;
      const urls: string[] = [];
      for (const photo of photos) {
        if (!photo.urls) continue;
        // Pick the largest resolution available
        const sortedKeys = Object.keys(photo.urls).sort(
          (a, b) => Number(b) - Number(a),
        );
        if (sortedKeys.length > 0 && photo.urls[sortedKeys[0]]) {
          urls.push(photo.urls[sortedKeys[0]]);
        }
      }
      if (urls.length > 0) return urls;
    }
  } catch (err) {
    console.warn(`Failed to fetch photos endpoint for activity ${activityId}:`, err);
  }
  // Fallback to primary photo from activity detail
  return primaryPhotoUrl ? [primaryPhotoUrl] : [];
}

/**
 * Download photos from Strava URLs and upload them to Cloudflare.
 * Images go to Cloudflare Images; videos go to Cloudflare Stream.
 * Returns tagged IDs in the form `cfi:<id>` or `cfs:<uid>`.
 * Per-photo failures are logged and skipped; the batch continues.
 */
export async function uploadStravaPhotosToCloudflare(photoUrls: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const url of photoUrls) {
    try {
      const fileResponse = await fetch(url);
      if (!fileResponse.ok) {
        console.warn(`Failed to download Strava photo: ${fileResponse.statusText}`);
        continue;
      }
      const blob = await fileResponse.blob();
      const contentType = fileResponse.headers.get("content-type") ?? "";
      const isVideo = contentType.startsWith("video/");
      const id = isVideo
        ? await uploadBlobToCloudflareStream(blob, "strava-sync")
        : await uploadBlobToCloudflareImages(blob, "strava-sync");
      ids.push(id);
    } catch (err) {
      console.warn("Error uploading Strava photo to Cloudflare:", err);
    }
  }
  return ids;
}

export interface StravaTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  expires_in: number;
  token_type: string;
}

// ---------------------------------------------------------------------------
// Plain async HTTP helpers — no Convex action context, no funrun permits.
// Call these directly from within actions instead of via ctx.runAction() to
// avoid nesting action calls (which exhaust Convex's concurrent permit pool).
// ---------------------------------------------------------------------------

/**
 * Exchange a Strava refresh token for a new access token via the Strava API.
 * Pure HTTP — does NOT update the database. Callers are responsible for
 * persisting the new tokens via ctx.runMutation(...updateStravaTokens).
 */
export async function httpRefreshStravaToken(refreshTokenStr: string): Promise<StravaTokenResponse> {
  const response = await fetch("https://www.strava.com/api/v3/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: process.env.NEXT_PUBLIC_STRAVA_CLIENT_ID,
      client_secret: process.env.STRAVA_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: refreshTokenStr,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("Failed to refresh Strava token:", errorText);
    throw new Error("Failed to refresh Strava token");
  }

  return (await response.json()) as StravaTokenResponse;
}

/**
 * Fetch a single Strava activity by ID. Pure HTTP — no Convex context needed.
 */
async function httpFetchStravaActivity(accessToken: string, activityId: number): Promise<StravaActivity> {
  const response = await fetch(
    `https://www.strava.com/api/v3/activities/${activityId}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!response.ok) {
    const errorText = await response.text();
    console.error("Failed to fetch Strava activity:", errorText);
    throw new Error("Failed to fetch activity from Strava");
  }

  return await response.json() as StravaActivity;
}

/**
 * Fetch a page of recent Strava activities. Pure HTTP — no Convex context needed.
 */
async function httpFetchStravaRecentActivities(
  accessToken: string,
  opts: { perPage?: number; page?: number; after?: number; before?: number }
): Promise<unknown[]> {
  const params = new URLSearchParams();
  params.set("per_page", String(opts.perPage ?? 30));
  params.set("page", String(opts.page ?? 1));
  if (opts.after) params.set("after", String(opts.after));
  if (opts.before) params.set("before", String(opts.before));

  const response = await fetch(
    `https://www.strava.com/api/v3/athlete/activities?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!response.ok) {
    const errorText = await response.text();
    console.error("Failed to fetch Strava activities:", errorText);
    throw new Error("Failed to fetch activities from Strava");
  }

  return await response.json() as unknown[];
}

// ---------------------------------------------------------------------------
// Convex action wrappers — kept for backward-compat / external callers.
// These are thin wrappers; internal code should call the http* helpers above.
// ---------------------------------------------------------------------------

/**
 * Refresh Strava access token if expired or expiring soon.
 * Returns the new access token, or "" if no refresh was needed.
 */
export const refreshToken = internalAction({
  args: {
    integrationId: v.id("userIntegrations"),
    currentExpiresAt: v.number(),
    refreshToken: v.string(),
  },
  handler: async (ctx, args): Promise<string> => {
    const now = Math.floor(Date.now() / 1000);
    if (args.currentExpiresAt > now + 3600) {
      return ""; // Still valid for more than an hour
    }

    console.log("Refreshing Strava token for integration:", args.integrationId);
    const data = await httpRefreshStravaToken(args.refreshToken);

    await ctx.runMutation(internal.mutations.integrations.updateStravaTokens, {
      integrationId: args.integrationId,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: data.expires_at,
    });

    return data.access_token;
  },
});

/**
 * Fetch activity details from Strava API.
 */
export const fetchActivity = internalAction({
  args: {
    accessToken: v.string(),
    activityId: v.number(),
  },
  handler: async (_ctx, args) => {
    return await httpFetchStravaActivity(args.accessToken, args.activityId);
  },
});

/**
 * Fetch recent activities from Strava API.
 */
export const fetchRecentActivities = internalAction({
  args: {
    accessToken: v.string(),
    perPage: v.optional(v.number()),
    page: v.optional(v.number()),
    after: v.optional(v.number()),
    before: v.optional(v.number()),
  },
  handler: async (_ctx, args) => {
    return await httpFetchStravaRecentActivities(args.accessToken, {
      perPage: args.perPage,
      page: args.page,
      after: args.after,
      before: args.before,
    });
  },
});

interface StravaActivity {
  id: number;
  name: string;
  type: string;
  sport_type: string;
  start_date: string;
  start_date_local?: string;
  elapsed_time: number;
  moving_time: number;
  distance?: number;
  average_speed?: number;
  max_speed?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  total_elevation_gain?: number;
  total_photo_count?: number;
  photos?: {
    primary?: {
      urls?: Record<string, string>;
    };
    count?: number;
  };
}

interface ScoringPreview {
  activityTypeId: string | null;
  activityTypeName: string | null;
  basePoints: number;
  bonusPoints: number;
  totalPoints: number;
  triggeredBonuses: Array<{
    description: string;
    bonusPoints: number;
  }>;
  metrics: Record<string, unknown>;
  mappingSource: "explicit" | "fallback" | "none";
}

/**
 * Fetch a single activity's details directly via the Strava API.
 * Used to enrich list results with photo URLs.
 */
async function fetchActivityDetail(
  accessToken: string,
  activityId: number
): Promise<StravaActivity | null> {
  try {
    const response = await fetch(
      `https://www.strava.com/api/v3/activities/${activityId}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!response.ok) {
      console.warn(`Failed to fetch detail for activity ${activityId}: ${response.status}`);
      return null;
    }
    return (await response.json()) as StravaActivity;
  } catch (err) {
    console.warn(`Error fetching detail for activity ${activityId}:`, err);
    return null;
  }
}

/**
 * Fetch recent Strava activities and preview how they would be scored
 * This handles token refresh and scoring calculation. Challenge admins only, and
 * only for people in their challenge.
 */
export const fetchActivitiesWithScoringPreview = action({
  args: {
    userId: v.id("users"),
    challengeId: v.id("challenges"),
    perPage: v.optional(v.number()),
    after: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{
    activities: Array<{
      stravaActivity: StravaActivity;
      scoring: ScoringPreview;
    }>;
    tokenRefreshed: boolean;
  }> => {
    const [{ isAdmin }, participation] = await Promise.all([
      ctx.runQuery(api.queries.participations.isUserChallengeAdmin, {
        challengeId: args.challengeId,
      }),
      ctx.runQuery(api.queries.participations.getByUserAndChallenge, {
        userId: args.userId,
        challengeId: args.challengeId,
      }),
    ]);
    if (!isAdmin || !participation || participation.leftAt) {
      throw new Error("Not authorized - challenge admin required");
    }
    const integration = await ctx.runQuery(
      internal.queries.integrations.getActiveStravaForUser,
      { userId: args.userId },
    );
    if (!integration?.accessToken || !integration.refreshToken) {
      throw new Error("No active Strava connection found.");
    }

    let accessToken = integration.accessToken;
    let tokenRefreshed = false;

    const now = Math.floor(Date.now() / 1000);

    if ((integration.expiresAt ?? 0) <= now + 3600) {
      console.log("Token expired or expiring soon, refreshing...");
      const data = await httpRefreshStravaToken(integration.refreshToken);
      await ctx.runMutation(internal.mutations.integrations.updateStravaTokens, {
        integrationId: integration._id,
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: data.expires_at,
      });
      accessToken = data.access_token;
      tokenRefreshed = true;
    }

    // Fetch activities from Strava — direct HTTP call, no nested action.
    const stravaActivities = await httpFetchStravaRecentActivities(accessToken, {
      perPage: args.perPage ?? 20,
      after: args.after,
    }) as StravaActivity[];

    // Enrich activities that have photos by fetching their detail endpoint
    // (the list endpoint only returns total_photo_count, not actual photo URLs)
    const activitiesWithPhotos = stravaActivities.filter(
      (a) => (a.total_photo_count ?? 0) > 0
    );

    if (activitiesWithPhotos.length > 0) {
      const photoDetails = await Promise.all(
        activitiesWithPhotos.map((a) =>
          fetchActivityDetail(accessToken, a.id)
        )
      );

      // Merge photo data back into the activity objects
      for (let i = 0; i < activitiesWithPhotos.length; i++) {
        const detail = photoDetails[i];
        if (detail?.photos) {
          activitiesWithPhotos[i].photos = detail.photos;
        }
      }
    }

    // Get challenge activity types and integration mappings for scoring preview
    const scoringData = await ctx.runQuery(internal.queries.admin.getScoringPreviewData, {
      challengeId: args.challengeId,
    });

    const results = stravaActivities.map((stravaActivity: StravaActivity) => {
      const scoring = calculateScoringPreview(stravaActivity, scoringData);
      return {
        stravaActivity,
        scoring,
      };
    });

    return {
      activities: results,
      tokenRefreshed,
    };
  },
});

interface ScoringData {
  activityTypes: Array<{
    _id: string;
    name: string;
    scoringConfig: Record<string, unknown>;
    bonusThresholds?: Array<{
      metric: string;
      threshold: number;
      bonusPoints: number;
      description: string;
    }>;
    isNegative: boolean;
  }>;
  integrationMappings: Array<{
    externalType: string;
    activityTypeId: string;
    metricMapping?: {
      primaryMetric: string;
      conversionFactor?: number;
      targetMetric?: string;
    };
  }>;
}

const SPORT_TYPE_MAPPING: Record<string, string[]> = {
  "Outdoor Run": ["Run", "TrailRun", "VirtualRun"],
  Running: ["Run", "TrailRun", "VirtualRun"],
  "Outdoor Cycling": ["Ride", "VirtualRide", "EBikeRide"],
  Cycling: ["Ride", "VirtualRide", "EBikeRide"],
  Swimming: ["Swim"],
  "Strength Training": ["WeightTraining", "Workout"],
  Walking: ["Walk", "Hike"],
  Yoga: ["Yoga"],
  "Hi-Intensity Cardio": ["CrossFit", "Elliptical", "Workout"],
  "Lo-Intensity Cardio": ["Elliptical", "Walk", "Hike", "Golf", "WeightTraining"],
  Rowing: ["Rowing"],
};

function calculateScoringPreview(
  stravaActivity: StravaActivity,
  scoringData: ScoringData
): ScoringPreview {
  // Extract metrics from Strava activity
  const metrics: Record<string, unknown> = {};

  metrics.minutes = Math.round(stravaActivity.elapsed_time / 60);
  metrics.moving_minutes = Math.round(stravaActivity.moving_time / 60);
  metrics.duration_minutes = metrics.minutes;

  if (stravaActivity.distance) {
    metrics.distance_km = stravaActivity.distance / 1000;
    metrics.distance_miles = stravaActivity.distance / 1609.344;
    metrics.kilometers = metrics.distance_km;
    metrics.miles = metrics.distance_miles;
  }

  // Find matching activity type
  let matchedActivityType: ScoringData["activityTypes"][0] | null = null;
  let metricMapping: ScoringData["integrationMappings"][0]["metricMapping"] | undefined;
  let mappingSource: "explicit" | "fallback" | "none" = "none";

  // First, check explicit integration mappings
  const explicitMapping = scoringData.integrationMappings.find(
    (m) =>
      m.externalType === stravaActivity.sport_type ||
      m.externalType === stravaActivity.type
  );

  if (explicitMapping) {
    matchedActivityType =
      scoringData.activityTypes.find((t) => t._id === explicitMapping.activityTypeId) || null;
    metricMapping = explicitMapping.metricMapping;
    mappingSource = "explicit";
  }

  // Fall back to name matching
  if (!matchedActivityType) {
    for (const [activityName, stravaTypes] of Object.entries(SPORT_TYPE_MAPPING)) {
      if (
        stravaTypes.includes(stravaActivity.sport_type) ||
        stravaTypes.includes(stravaActivity.type)
      ) {
        const keyLower = activityName.toLowerCase();
        matchedActivityType =
          scoringData.activityTypes.find((t) => {
            const nameLower = t.name.toLowerCase();
            return nameLower.includes(keyLower) || keyLower.includes(nameLower);
          }) || null;

        if (matchedActivityType) {
          mappingSource = "fallback";
          break;
        }
      }
    }
  }

  if (!matchedActivityType) {
    return {
      activityTypeId: null,
      activityTypeName: null,
      basePoints: 0,
      bonusPoints: 0,
      totalPoints: 0,
      triggeredBonuses: [],
      metrics,
      mappingSource: "none",
    };
  }

  // Apply metric mapping if configured
  if (metricMapping) {
    const { primaryMetric, conversionFactor, targetMetric } = metricMapping;
    const sourceValue = metrics[primaryMetric] as number | undefined;

    if (sourceValue !== undefined) {
      const convertedValue = conversionFactor
        ? sourceValue * conversionFactor
        : sourceValue;

      const targetKey = targetMetric || primaryMetric;
      metrics[targetKey] = convertedValue;
    }
  }

  // Calculate base points
  const config = matchedActivityType.scoringConfig;
  let basePoints = 0;

  const scoringType = config["type"] as string | undefined;

  if (scoringType === "tiered") {
    const tieredMetric = config["metric"] as string | undefined;
    const tiers = config["tiers"] as Array<{ maxValue?: number; points: number }> | undefined;
    const metricValue = metrics[tieredMetric || ""] as number | undefined;

    if (tiers && metricValue !== undefined) {
      for (const tier of tiers) {
        if (tier.maxValue === undefined || metricValue <= tier.maxValue) {
          basePoints = tier.points;
          break;
        }
      }
      if (basePoints === 0 && tiers.length > 0) {
        basePoints = tiers[tiers.length - 1].points;
      }
    }
  } else if (scoringType === "completion") {
    basePoints = (config["fixedPoints"] as number) || (config["points"] as number) || 0;
  } else {
    // Unit-based scoring
    const unit = config["unit"] as string | undefined;
    const pointsPerUnit = (config["pointsPerUnit"] as number) || 0;
    const baseConfigPoints = (config["basePoints"] as number) || 0;
    const maxUnits = config["maxUnits"] as number | undefined;

    if (unit && metrics[unit] !== undefined) {
      let unitValue = metrics[unit] as number;
      if (maxUnits !== undefined && unitValue > maxUnits) {
        unitValue = maxUnits;
      }
      basePoints = baseConfigPoints + unitValue * pointsPerUnit;
    } else {
      basePoints = baseConfigPoints;
    }
  }

  // Calculate threshold bonuses
  const triggeredBonuses: ScoringPreview["triggeredBonuses"] = [];
  let bonusPoints = 0;

  if (matchedActivityType.bonusThresholds) {
    for (const threshold of matchedActivityType.bonusThresholds) {
      // Map threshold metric to actual metric value
      const metricValue = getMetricValueForThreshold(threshold.metric, metrics);

      if (metricValue !== undefined && metricValue >= threshold.threshold) {
        triggeredBonuses.push({
          description: threshold.description,
          bonusPoints: threshold.bonusPoints,
        });
        bonusPoints += threshold.bonusPoints;
      }
    }
  }

  const signedBasePoints = applyActivityPointSign(basePoints, matchedActivityType.isNegative);
  const signedBonusPoints = applyActivityPointSign(bonusPoints, matchedActivityType.isNegative);
  const signedTotalPoints = applyActivityPointSign(basePoints + bonusPoints, matchedActivityType.isNegative);

  return {
    activityTypeId: matchedActivityType._id,
    activityTypeName: matchedActivityType.name,
    basePoints: Math.round(signedBasePoints * 100) / 100,
    bonusPoints: Math.round(signedBonusPoints * 100) / 100,
    totalPoints: Math.round(signedTotalPoints * 100) / 100,
    triggeredBonuses,
    metrics,
    mappingSource,
  };
}

function getMetricValueForThreshold(
  thresholdMetric: string,
  metrics: Record<string, unknown>
): number | undefined {
  // Map threshold metrics to activity metrics
  const metricMapping: Record<string, string[]> = {
    distance_miles: ["miles", "distance_miles"],
    distance_km: ["kilometers", "distance_km", "km"],
    duration_minutes: ["minutes", "duration_minutes"],
  };

  const possibleKeys = metricMapping[thresholdMetric] || [thresholdMetric];

  for (const key of possibleKeys) {
    if (metrics[key] !== undefined) {
      return metrics[key] as number;
    }
  }

  return undefined;
}

/**
 * User-facing: test Strava connection and fetch recent activities with scoring
 * preview for a specific challenge. Looks up the current user's integration
 * internally so tokens are never sent to the client.
 */
export const testStravaConnection = action({
  args: {
    challengeId: v.id("challenges"),
    perPage: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{
    activities: Array<{
      stravaActivity: StravaActivity;
      scoring: ScoringPreview;
      alreadyImported: boolean;
      potentialDuplicate: {
        activityId: string;
        reason: string;
        confidence: "high" | "medium";
      } | null;
    }>;
    tokenRefreshed: boolean;
  }> => {
    // Authenticate: look up the current user via the public query (shares auth context)
    const user = await ctx.runQuery(api.queries.users.current, {});
    if (!user) {
      throw new Error("Not authenticated");
    }

    // Look up the user's active Strava integration
    const integration = await ctx.runQuery(
      internal.queries.integrations.getActiveStravaForUser,
      { userId: user._id },
    );

    if (!integration || !integration.accessToken || !integration.refreshToken) {
      throw new Error("No active Strava connection found. Please reconnect Strava.");
    }

    // Delegate to the existing preview action logic (token refresh + fetch + scoring)
    let accessToken = integration.accessToken;
    let tokenRefreshed = false;

    const now = Math.floor(Date.now() / 1000);
    if ((integration.expiresAt ?? 0) <= now + 3600) {
      const data = await httpRefreshStravaToken(integration.refreshToken);
      await ctx.runMutation(internal.mutations.integrations.updateStravaTokens, {
        integrationId: integration._id,
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: data.expires_at,
      });
      accessToken = data.access_token;
      tokenRefreshed = true;
    }

    const stravaActivities = (await httpFetchStravaRecentActivities(accessToken, {
      perPage: args.perPage ?? 10,
    })) as StravaActivity[];

    // Enrich activities that have photos
    const activitiesWithPhotos = stravaActivities.filter(
      (a) => (a.total_photo_count ?? 0) > 0,
    );
    if (activitiesWithPhotos.length > 0) {
      const photoDetails = await Promise.all(
        activitiesWithPhotos.map((a) => fetchActivityDetail(accessToken, a.id)),
      );
      for (let i = 0; i < activitiesWithPhotos.length; i++) {
        const detail = photoDetails[i];
        if (detail?.photos) {
          activitiesWithPhotos[i].photos = detail.photos;
        }
      }
    }

    // Get scoring data and calculate previews
    const scoringData = await ctx.runQuery(
      internal.queries.admin.getScoringPreviewData,
      { challengeId: args.challengeId },
    );

    // Check which activities are already imported into this challenge
    const existingChecks = await Promise.all(
      stravaActivities.map((a: StravaActivity) =>
        ctx.runQuery(
          internal.mutations.stravaWebhook.getExistingActivity,
          {
            userId: user._id,
            challengeId: args.challengeId,
            externalId: String(a.id),
          },
        ),
      ),
    );

    const scoringResults = stravaActivities.map((stravaActivity: StravaActivity) =>
      calculateScoringPreview(stravaActivity, scoringData),
    );

    // Duplicate detection: find manually-logged activities that may be duplicates
    // Compute the date range from the Strava activities
    const stravaDates = stravaActivities.map((a: StravaActivity) =>
      (a.start_date_local ?? a.start_date).split("T")[0],
    );
    const uniqueDates = [...new Set(stravaDates)].sort();
    let duplicateMap = new Map<number, DuplicateMatch>();
    if (uniqueDates.length > 0) {
      const startDateMs = parseDateOnlyToUtcMs(uniqueDates[0]);
      const endDateMs = parseDateOnlyToUtcMs(uniqueDates[uniqueDates.length - 1]);

      const manualActivities = await ctx.runQuery(
        internal.queries.admin.getManualActivitiesForDateRange,
        {
          userId: user._id,
          challengeId: args.challengeId,
          startDateMs,
          endDateMs,
        },
      ) as CandidateActivity[];

      if (manualActivities.length > 0) {
        const stravaForCheck: StravaActivityForDuplicateCheck[] =
          stravaActivities.map((a: StravaActivity, i: number) => ({
            loggedDateStr: stravaDates[i],
            activityTypeId: scoringResults[i].activityTypeId,
            metrics: scoringResults[i].metrics as Record<string, unknown>,
          }));

        duplicateMap = findPotentialDuplicates(stravaForCheck, manualActivities);
      }
    }

    const results = stravaActivities.map((stravaActivity: StravaActivity, i: number) => {
      const dup = duplicateMap.get(i);
      return {
        stravaActivity,
        scoring: scoringResults[i],
        alreadyImported: existingChecks[i] !== null,
        potentialDuplicate: dup
          ? { activityId: String(dup.activityId), reason: dup.reason, confidence: dup.confidence }
          : null,
      };
    });

    return { activities: results, tokenRefreshed };
  },
});

/**
 * User-facing: import a single Strava activity into a challenge.
 * Delegates to the existing createFromStrava internal mutation so all
 * scoring, streak, and category logic is applied consistently.
 */
export const importStravaActivity = action({
  args: {
    challengeId: v.id("challenges"),
    stravaActivityData: v.any(),
  },
  handler: async (ctx, args): Promise<{ activityId: string | null }> => {
    const user = await ctx.runQuery(api.queries.users.current, {});
    if (!user) {
      throw new Error("Not authenticated");
    }

    const externalId = String(
      (args.stravaActivityData as StravaActivity).id,
    );

    // Check for duplicate
    const existing = await ctx.runQuery(
      internal.mutations.stravaWebhook.getExistingActivity,
      { userId: user._id, challengeId: args.challengeId, externalId },
    );
    if (existing) {
      throw new Error("This activity has already been imported into this challenge.");
    }

    // Delegate to the existing internal mutation
    const activityId = await ctx.runMutation(
      internal.mutations.stravaWebhook.createFromStrava,
      {
        userId: user._id,
        challengeId: args.challengeId,
        stravaActivity: args.stravaActivityData,
      },
    );

    return { activityId: activityId ? String(activityId) : null };
  },
});

interface StravaWebhookEvent {
  aspect_type: "create" | "update" | "delete";
  event_time: number;
  object_id: number;
  object_type: "activity" | "athlete";
  owner_id: number;
  subscription_id: number;
  updates?: {
    title?: string;
    type?: string;
    private?: boolean;
    authorized?: boolean;
  };
}

/**
 * Process a Strava webhook event (called from HTTP action)
 */
export const processStravaWebhook = internalAction({
  args: {
    payloadId: v.id("webhookPayloads"),
    event: v.any(),
  },
  handler: async (ctx, args) => {
    const body = args.event as StravaWebhookEvent;

    // Only process activity events
    if (body.object_type !== "activity") {
      console.log("Ignoring non-activity event:", body.object_type);
      await ctx.runMutation(internal.mutations.webhookPayloads.updateStatus, {
        payloadId: args.payloadId,
        status: "completed" as const,
        processingResult: { skipped: true, reason: "non_activity_event" },
      });
      return;
    }

    // Mark as processing
    await ctx.runMutation(internal.mutations.webhookPayloads.updateStatus, {
      payloadId: args.payloadId,
      status: "processing" as const,
    });

    // Find user by Strava athlete ID
    const integrationData = await ctx.runQuery(
      internal.queries.integrations.getByAthleteId,
      { athleteId: body.owner_id }
    );

    if (!integrationData) {
      console.log("No user found for Strava athlete:", body.owner_id);
      await ctx.runMutation(internal.mutations.webhookPayloads.updateStatus, {
        payloadId: args.payloadId,
        status: "completed" as const,
        processingResult: { skipped: true, reason: "no_user_found", athleteId: body.owner_id },
      });
      return;
    }

    const { integration, user } = integrationData;
    console.log("Found user:", { userId: user._id, athleteId: body.owner_id });

    // Handle delete event
    if (body.aspect_type === "delete") {
      console.log("Processing delete for activity:", body.object_id);
      const result = await ctx.runMutation(
        internal.mutations.stravaWebhook.deleteFromStrava,
        { externalId: body.object_id.toString() }
      );
      console.log("Delete result:", result);
      await ctx.runMutation(internal.mutations.webhookPayloads.updateStatus, {
        payloadId: args.payloadId,
        status: "completed" as const,
        processingResult: { deleted: result.deleted },
      });
      return;
    }

    // For create/update, we need to fetch activity details
    let accessToken = integration.accessToken;
    if (!accessToken || !integration.refreshToken || !integration.expiresAt) {
      console.error("Missing token data for integration:", integration._id);
      await ctx.runMutation(internal.mutations.webhookPayloads.updateStatus, {
        payloadId: args.payloadId,
        status: "failed" as const,
        error: "Integration missing token data",
      });
      return;
    }

    // Refresh token if needed — call HTTP helper directly to avoid consuming
    // a second funrun permit (nested ctx.runAction was the root cause of
    // "Couldn't acquire a permit on this funrun" under concurrent webhooks).
    const now = Math.floor(Date.now() / 1000);
    if (integration.expiresAt <= now + 3600) {
      console.log("Refreshing Strava token for integration:", integration._id);
      const tokenData = await httpRefreshStravaToken(integration.refreshToken);
      await ctx.runMutation(internal.mutations.integrations.updateStravaTokens, {
        integrationId: integration._id,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresAt: tokenData.expires_at,
      });
      accessToken = tokenData.access_token;
    }

    // Fetch activity details from Strava — direct HTTP call, no nested action.
    console.log("Fetching activity details from Strava:", body.object_id);
    const activity = await httpFetchStravaActivity(accessToken!, body.object_id);

    const activityJsonSize = JSON.stringify(activity).length;
    const expectedPhotos = activity.total_photo_count ?? 0;
    const hasPhotoUrls = !!activity.photos?.primary?.urls;
    console.log("Activity details:", {
      id: activity.id,
      name: activity.name,
      type: activity.type,
      sport_type: activity.sport_type,
      date: activity.start_date,
      jsonBytes: activityJsonSize,
      expectedPhotos,
      hasPhotoUrls,
    });

    // Get user's challenge participations
    const participations = await ctx.runQuery(
      internal.mutations.stravaWebhook.getUserParticipations,
      { userId: user._id }
    );

    if (!participations || participations.length === 0) {
      console.log("No active challenges for user:", user._id);
      await ctx.runMutation(internal.mutations.webhookPayloads.updateStatus, {
        payloadId: args.payloadId,
        status: "completed" as const,
        processingResult: { processed_challenges: 0, reason: "no_active_challenges" },
      });
      return;
    }

    console.log("Found challenge participations:", participations.length);

    // Process each challenge using the activity's local date for comparison
    const activityLocalDateStr = (activity.start_date_local ?? activity.start_date).split("T")[0];
    let processedChallenges = 0;
    const createdActivityIds: string[] = [];

    for (const { challenge } of participations) {
      if (!challenge) continue;

      const challengeStartStr = coerceDateOnlyToString(challenge.startDate);
      const challengeEndStr = coerceDateOnlyToString(challenge.endDate);

      // Check if activity local date is within challenge bounds (date-only comparison)
      if (activityLocalDateStr < challengeStartStr || activityLocalDateStr > challengeEndStr) {
        console.log("Activity outside challenge dates:", {
          activity_local_date: activityLocalDateStr,
          challenge_start: challengeStartStr,
          challenge_end: challengeEndStr,
        });
        continue;
      }

      console.log("Processing activity for challenge:", challenge._id);

      // Create/update activity
      try {
        const result = await ctx.runMutation(
          internal.mutations.stravaWebhook.createFromStrava,
          {
            userId: user._id,
            challengeId: challenge._id,
            stravaActivity: activity,
          }
        );

        if (result) {
          processedChallenges++;
          createdActivityIds.push(result);
          console.log("Successfully processed activity for challenge:", challenge._id);
        } else {
          console.log("No matching activity type for challenge:", challenge._id);
        }
      } catch (error: unknown) {
        console.error(
          `createFromStrava failed: userId=${user._id} challengeId=${challenge._id} stravaActivityId=${activity.id} jsonBytes=${activityJsonSize}`,
          error,
        );
        throw error;
      }
    }

    console.log(
      `Strava Webhook: Completed (processed ${processedChallenges} challenges)`
    );

    // If photos are available, download from Strava and upload to Cloudflare.
    // If photos are expected but not yet available (async processing),
    // schedule a delayed re-fetch.
    if (processedChallenges > 0 && expectedPhotos > 0) {
      // Count photos already uploaded to Cloudflare. Legacy Cloudinary IDs are
      // deliberately not counted: that cloud is gone, so those photos need re-uploading.
      const existingActivity = createdActivityIds.length > 0
        ? await ctx.runQuery(
            internal.mutations.stravaWebhook.getExistingActivity,
            {
              userId: user._id,
              challengeId: participations[0].challenge!._id,
              externalId: activity.id.toString(),
            },
          )
        : null;
      const existingMediaCount = existingActivity?.optimizedMediaIds?.length ?? 0;

      if (hasPhotoUrls && existingMediaCount < expectedPhotos) {
        // New or additional photos — fetch all from Strava and re-upload full set
        const primaryUrls = activity.photos?.primary?.urls;
        const primaryFallback = primaryUrls
          ? primaryUrls[Object.keys(primaryUrls).sort((a, b) => Number(b) - Number(a))[0]] ?? null
          : null;
        const photoUrls = await httpFetchStravaActivityPhotos(
          accessToken!, activity.id, primaryFallback,
        );
        if (photoUrls.length > existingMediaCount) {
          const uploadedIds = await uploadStravaPhotosToCloudflare(photoUrls);
          if (uploadedIds.length > 0) {
            for (const activityId of createdActivityIds) {
              await ctx.runMutation(
                internal.mutations.backfillCloudinary.patchOptimizedMediaIds,
                { activityId: activityId as Id<"activities">, optimizedMediaIds: uploadedIds },
              );
            }
            console.log(
              `Uploaded ${uploadedIds.length} Strava photos to Cloudflare for activity ${activity.id} (was ${existingMediaCount})`
            );
          }
        }
      } else if (!hasPhotoUrls && existingMediaCount === 0) {
        console.log(
          `Strava photos pending (expected ${expectedPhotos}), scheduling retry in 90s for activity ${activity.id}`
        );
        await ctx.scheduler.runAfter(
          90_000,
          internal.actions.strava.retryStravaActivityPhotos,
          {
            athleteId: body.owner_id,
            stravaActivityId: body.object_id,
          }
        );
      }
    }

    await ctx.runMutation(internal.mutations.webhookPayloads.updateStatus, {
      payloadId: args.payloadId,
      status: "completed" as const,
      processingResult: { processed_challenges: processedChallenges },
    });
  },
});

/**
 * Retry fetching a Strava activity to pick up photos that weren't available
 * at initial webhook processing time (Strava processes photos asynchronously).
 * Downloads photos and uploads them to Cloudflare.
 */
export const retryStravaActivityPhotos = internalAction({
  args: {
    athleteId: v.number(),
    stravaActivityId: v.number(),
  },
  handler: async (ctx, args) => {
    console.log(
      `Retrying Strava photo fetch: athleteId=${args.athleteId} activityId=${args.stravaActivityId}`
    );

    // Look up user integration
    const integrationData = await ctx.runQuery(
      internal.queries.integrations.getByAthleteId,
      { athleteId: args.athleteId }
    );
    if (!integrationData) {
      console.log("No user found for Strava athlete on retry:", args.athleteId);
      return;
    }

    const { integration, user } = integrationData;

    // Refresh token if needed
    let accessToken = integration.accessToken;
    if (!accessToken || !integration.refreshToken || !integration.expiresAt) {
      console.error("Missing token data for integration on retry:", integration._id);
      return;
    }

    const now = Math.floor(Date.now() / 1000);
    if (integration.expiresAt <= now + 3600) {
      const tokenData = await httpRefreshStravaToken(integration.refreshToken);
      await ctx.runMutation(internal.mutations.integrations.updateStravaTokens, {
        integrationId: integration._id,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresAt: tokenData.expires_at,
      });
      accessToken = tokenData.access_token;
    }

    // Fetch all photos via the photos endpoint
    const photoUrls = await httpFetchStravaActivityPhotos(
      accessToken!, args.stravaActivityId, null,
    );

    if (photoUrls.length === 0) {
      console.log(
        `Strava photo retry: still no photos available for activity ${args.stravaActivityId}`
      );
      return;
    }

    console.log(
      `Strava photo retry: found ${photoUrls.length} photos for activity ${args.stravaActivityId}`
    );

    // Upload to Cloudflare
    const uploadedIds = await uploadStravaPhotosToCloudflare(photoUrls);
    if (uploadedIds.length === 0) {
      console.log("Strava photo retry: Cloudflare upload failed for all photos");
      return;
    }

    // Re-process through createFromStrava to update the activity (scoring, imageUrl, etc.)
    // then patch with the uploaded media IDs
    const activity = await httpFetchStravaActivity(accessToken!, args.stravaActivityId);
    const participations = await ctx.runQuery(
      internal.mutations.stravaWebhook.getUserParticipations,
      { userId: user._id }
    );

    if (!participations || participations.length === 0) return;

    const activityLocalDateStr = (activity.start_date_local ?? activity.start_date).split("T")[0];

    for (const { challenge } of participations) {
      if (!challenge) continue;

      const challengeStartStr = coerceDateOnlyToString(challenge.startDate);
      const challengeEndStr = coerceDateOnlyToString(challenge.endDate);

      if (activityLocalDateStr < challengeStartStr || activityLocalDateStr > challengeEndStr) {
        continue;
      }

      try {
        const activityId = await ctx.runMutation(
          internal.mutations.stravaWebhook.createFromStrava,
          {
            userId: user._id,
            challengeId: challenge._id,
            stravaActivity: activity,
          }
        );
        if (activityId) {
          await ctx.runMutation(
            internal.mutations.backfillCloudinary.patchOptimizedMediaIds,
            { activityId: activityId as Id<"activities">, optimizedMediaIds: uploadedIds },
          );
        }
      } catch (error) {
        console.error(
          `Photo retry failed: userId=${user._id} challengeId=${challenge._id}`,
          error,
        );
      }
    }

    console.log(
      `Strava photo retry: uploaded ${uploadedIds.length} photos to Cloudflare for activity ${args.stravaActivityId}`
    );
  },
});
