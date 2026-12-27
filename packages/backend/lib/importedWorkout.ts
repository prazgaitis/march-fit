import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { dateOnlyToUtcMs } from "./dateOnly";
import { isHighIntensity } from "./heartRate";

// Different providers assign different IDs to the same recording. Preserve
// separate sessions on the same day, including repeated runs of equal length.
export async function otherProviderMatch(
  ctx: MutationCtx,
  workout: {
    userId: Id<"users">;
    challengeId: Id<"challenges">;
    activityTypeId: Id<"activityTypes">;
    otherIntensityId?: Id<"activityTypes">;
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
        q.or(
          q.eq(q.field("activityTypeId"), workout.activityTypeId),
          // Providers can measure heart rate differently and land either side of the cutoff.
          q.eq(q.field("activityTypeId"), workout.otherIntensityId ?? workout.activityTypeId),
        ),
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

// Maps activity type name keywords → provider sport types, tried in order.
// Multiple keys can map to the same sport to handle different naming
// conventions (e.g. "Running" vs "Outdoor Run" vs "Run").
const GENERAL_SPORTS = [
  "Elliptical", "Workout", "CrossFit", "Crossfit", "HighIntensityIntervalTraining",
  "StairStepper", "Walk", "Hike", "Golf",
];
// Heart rate never moves these from a low-intensity type to a high-intensity one.
const LOW_INTENSITY_SPORTS = ["WeightTraining", "Pilates", "CoreTraining"];
const SPORT_TYPE_MAPPING: Record<string, string[]> = {
  Run: ["Run", "TrailRun", "VirtualRun"],
  Running: ["Run", "TrailRun", "VirtualRun"],
  Cycling: ["Ride", "VirtualRide", "EBikeRide"],
  Swimming: ["Swim"],
  "Strength Training": ["WeightTraining"],
  Walking: ["Walk", "Hike"],
  Yoga: ["Yoga"],
  Rowing: ["Rowing"],
  HIIT: ["HighIntensityIntervalTraining"],
  "Lo-Intensity Cardio": [...GENERAL_SPORTS, ...LOW_INTENSITY_SPORTS],
  "Hi-Intensity Cardio": GENERAL_SPORTS,
  // A generic workout, in challenges without an intensity category.
  Strength: ["Workout"],
};

export const isHighType = (type: { name: string }) => /^hi(gh)?[\s-]+intensity/i.test(type.name);
const isLowType = (type: { name: string }) => /^low?[\s-]+intensity/i.test(type.name);

interface ImportedSport {
  type: string;
  sport_type: string;
  average_heartrate?: number;
}

/**
 * Picks the activity type for an imported workout: the challenge's own mapping
 * first, then its name. Where a challenge has both a high- and a low-intensity
 * type, heart rate decides between them. Other challenges keep the plain match.
 */
export function chooseWorkoutType<T extends { _id: string; name: string }, M extends {
  externalType: string; activityTypeId: string;
}>(
  types: T[],
  mappings: M[],
  workout: ImportedSport,
  maxHeartRate?: number | null,
): { type: T; mapping?: M; otherIntensity?: T } | null {
  const sports = [workout.sport_type, workout.type];
  const mapping = mappings.find((m) => sports.includes(m.externalType));
  let match = mapping && types.find((type) => type._id === mapping.activityTypeId);
  if (!match) {
    for (const [name, mapped] of Object.entries(SPORT_TYPE_MAPPING)) {
      if (!sports.some((sport) => mapped.includes(sport))) continue;
      const key = name.toLowerCase();
      match = types.find((type) => {
        const typeName = type.name.toLowerCase();
        // Bidirectional: "outdoor run" includes "run", OR "running" includes "run"
        return typeName.includes(key) || key.includes(typeName);
      });
      if (match) break;
    }
  }
  if (!match) return null;
  if (!isHighType(match) && !isLowType(match)) return { type: match, mapping };

  const high = isHighType(match) ? match : types.find(isHighType);
  const low = isLowType(match) ? match : types.find(isLowType);
  const alwaysLow = match === low && sports.some((sport) => LOW_INTENSITY_SPORTS.includes(sport));
  if (!high || !low) return { type: match, mapping };
  const upgrade = !alwaysLow && isHighIntensity(workout.average_heartrate, maxHeartRate);
  return { type: upgrade ? high : low, mapping, otherIntensity: upgrade ? low : high };
}

export interface WorkoutTypeResult {
  activityTypeId: Id<"activityTypes">;
  metricMapping?: MetricMappingConfig;
  // The other intensity category, where another provider may have put the same workout.
  otherIntensityId?: Id<"activityTypes">;
}

export async function maxHeartRateFor(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const settings = await ctx.db
    .query("heartRateSettings")
    .withIndex("userId", (q) => q.eq("userId", userId))
    .first();
  return settings?.maxHeartRate ?? null;
}

/**
 * Detects the activity type ID for a member's imported workout.
 * Returns both the activity type ID and any configured metric mapping
 */
export async function detectWorkoutType(
  ctx: MutationCtx,
  challengeId: Id<"challenges">,
  userId: Id<"users">,
  workout: ImportedSport,
  service: "strava" | "apple_health" = "strava",
): Promise<WorkoutTypeResult | null> {
  const [types, mappings, maxHeartRate] = await Promise.all([
    ctx.db
      .query("activityTypes")
      .withIndex("challengeId", (q) => q.eq("challengeId", challengeId))
      .collect(),
    ctx.db
      .query("integrationMappings")
      .withIndex("challengeId", (q) => q.eq("challengeId", challengeId))
      .filter((q) => q.eq(q.field("service"), service))
      .collect(),
    maxHeartRateFor(ctx, userId),
  ]);
  const choice = chooseWorkoutType(types, mappings, workout, maxHeartRate);
  return choice && {
    activityTypeId: choice.type._id,
    metricMapping: choice.mapping?.metricMapping as MetricMappingConfig | undefined,
    otherIntensityId: choice.otherIntensity?._id,
  };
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
