import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { dateOnlyToUtcMs } from "./dateOnly";

// Different providers assign different IDs to the same recording. Preserve
// separate sessions on the same day, including repeated runs of equal length.
export async function otherProviderMatch(
  ctx: MutationCtx,
  workout: {
    userId: Id<"users">;
    challengeId: Id<"challenges">;
    activityTypeId: Id<"activityTypes">;
    source: "strava" | "apple_health";
    loggedDate: string;
    localTime?: string;
    metrics: Record<string, unknown>;
  },
) {
  if (!workout.localTime) return null;
  const opposite = workout.source === "strava" ? "apple_health" : "strava";
  const candidates = await ctx.db
    .query("activities")
    .withIndex("by_user_challenge_date", (q) =>
      q
        .eq("userId", workout.userId)
        .eq("challengeId", workout.challengeId)
        .eq("loggedDate", dateOnlyToUtcMs(workout.loggedDate)),
    )
    .filter((q) =>
      q.and(
        q.eq(q.field("source"), opposite),
        q.eq(q.field("activityTypeId"), workout.activityTypeId),
        q.eq(q.field("deletedAt"), undefined),
      ),
    )
    .collect();

  const minute = (time: string) => {
    const [hour, min] = time.split(":").map(Number);
    return hour * 60 + min;
  };
  const start = minute(workout.localTime);
  return candidates.find((candidate) => {
    if (!candidate.localTime) return false;
    const delta = Math.abs(minute(candidate.localTime) - start);
    if (delta === 0) return true;
    // Allow clock skew only for longer sessions with corroborating metrics.
    if (!(delta <= 2)) return false;
    const a = candidate.metrics?.minutes;
    const b = workout.metrics.minutes;
    if (typeof a !== "number" || typeof b !== "number" ||
        Math.min(a, b) < 10 || Math.abs(a - b) > 1) return false;
    const km = candidate.metrics?.distance_km;
    const otherKm = workout.metrics.distance_km;
    return typeof km !== "number" || typeof otherKm !== "number" ||
      Math.abs(km - otherKm) <= 0.05 * Math.max(km, otherKm);
  }) ?? null;
}

export interface MetricMappingConfig {
  // Which Strava metric to use as the primary scoring metric
  primaryMetric:
    | "distance_km"
    | "distance_miles"
    | "minutes"
    | "moving_minutes";
  // Optional conversion to apply (e.g., km to miles = 0.621371)
  conversionFactor?: number;
  // Target metric name in the activity (defaults to primaryMetric)
  targetMetric?: string;
}

// Maps activity type name keywords → Strava sport_type/type values.
// Multiple keys can map to the same Strava types to handle different naming
// conventions (e.g. "Running" vs "Outdoor Run" vs "Run").
const SPORT_TYPE_MAPPING: Record<string, string[]> = {
  Run: ["Run", "TrailRun", "VirtualRun"],
  Running: ["Run", "TrailRun", "VirtualRun"],
  Cycling: ["Ride", "VirtualRide", "EBikeRide"],
  Swimming: ["Swim"],
  "Strength Training": ["WeightTraining", "Workout"],
  Walking: ["Walk", "Hike"],
  Yoga: ["Yoga"],
  Rowing: ["Rowing"],
  "Hi-Intensity Cardio": ["CrossFit", "Elliptical", "Workout"],
  "Lo-Intensity Cardio": [
    "Elliptical",
    "Walk",
    "Hike",
    "Golf",
    "WeightTraining",
  ],
};

export interface WorkoutTypeResult {
  activityTypeId: Id<"activityTypes">;
  metricMapping?: MetricMappingConfig;
}

/**
 * Detects the activity type ID based on Strava sport_type/type
 * Returns both the activity type ID and any configured metric mapping
 */
export async function detectWorkoutType(
  ctx: MutationCtx,
  challengeId: Id<"challenges">,
  workout: { type: string; sport_type: string },
  service: "strava" | "apple_health" = "strava",
): Promise<WorkoutTypeResult | null> {
  // First check integration mappings
  const mapping = await ctx.db
    .query("integrationMappings")
    .withIndex("challengeId", (q) => q.eq("challengeId", challengeId))
    .filter((q) =>
      q.and(
        q.eq(q.field("service"), service),
        q.or(
          q.eq(q.field("externalType"), workout.sport_type),
          q.eq(q.field("externalType"), workout.type),
        ),
      ),
    )
    .first();

  if (mapping) {
    return {
      activityTypeId: mapping.activityTypeId,
      metricMapping: mapping.metricMapping as MetricMappingConfig | undefined,
    };
  }

  // Fall back to name matching
  for (const [activityName, stravaTypes] of Object.entries(
    SPORT_TYPE_MAPPING,
  )) {
    if (
      stravaTypes.includes(workout.sport_type) ||
      stravaTypes.includes(workout.type)
    ) {
      const activityTypes = await ctx.db
        .query("activityTypes")
        .withIndex("challengeId", (q) => q.eq("challengeId", challengeId))
        .collect();

      const keyLower = activityName.toLowerCase();
      const matchingType = activityTypes.find((type) => {
        const nameLower = type.name.toLowerCase();
        // Bidirectional: "outdoor run" includes "run", OR "running" includes "run"
        return nameLower.includes(keyLower) || keyLower.includes(nameLower);
      });

      if (matchingType) {
        return { activityTypeId: matchingType._id };
      }
    }
  }

  return null;
}

export function workoutMetrics(
  workout: { elapsed_time: number; moving_time: number; distance?: number },
  metricMapping?: MetricMappingConfig,
): Record<string, unknown> {
  const metrics: Record<string, unknown> = {};
  // Always include duration in minutes (both elapsed and moving)
  metrics.minutes = Math.round(workout.elapsed_time / 60);
  metrics.moving_minutes = Math.round(workout.moving_time / 60);

  // Add distance if available (both km and miles, plus canonical scoring keys)
  if (workout.distance) {
    const km = workout.distance / 1000;
    const miles = workout.distance / 1609.344;
    metrics.distance_km = km;
    metrics.distance_miles = miles;
    // Canonical keys for scoring compatibility (scoring configs use "miles"/"kilometers")
    metrics.miles = miles;
    metrics.kilometers = km;
  }

  // Apply metric mapping if configured
  if (metricMapping) {
    const { primaryMetric, conversionFactor, targetMetric } = metricMapping;
    const sourceValue = metrics[primaryMetric] as number | undefined;

    if (sourceValue !== undefined) {
      const convertedValue = conversionFactor
        ? sourceValue * conversionFactor
        : sourceValue;

      // Set the target metric (defaults to the primary metric name)
      const targetKey = targetMetric || primaryMetric;
      metrics[targetKey] = convertedValue;

      // Also set common aliases for scoring compatibility
      if (targetKey === "miles" || targetKey === "distance_miles") {
        metrics.miles = convertedValue;
        metrics.distance_miles = convertedValue;
      } else if (targetKey === "kilometers" || targetKey === "distance_km") {
        metrics.kilometers = convertedValue;
        metrics.distance_km = convertedValue;
      } else if (targetKey === "minutes" || targetKey === "duration_minutes") {
        metrics.minutes = convertedValue;
        metrics.duration_minutes = convertedValue;
      }
    }
  }

  return metrics;
}
