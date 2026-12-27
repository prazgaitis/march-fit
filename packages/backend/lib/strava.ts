import { workoutMetrics, type MetricMappingConfig } from "./importedWorkout";
import { Id } from "../_generated/dataModel";

// Available Strava metrics that can be mapped
export const STRAVA_METRICS = [
  { value: "distance_km", label: "Distance (km)", description: "Total distance in kilometers" },
  { value: "distance_miles", label: "Distance (miles)", description: "Total distance in miles" },
  { value: "minutes", label: "Duration (elapsed)", description: "Total elapsed time in minutes" },
  { value: "moving_minutes", label: "Duration (moving)", description: "Moving time in minutes" },
] as const;

export interface StravaActivity {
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
  kudos_count: number;
  achievement_count: number;
  athlete_count: number;
  photo_count: number;
  total_photo_count?: number;
  private: boolean;
  flagged: boolean;
  // Location data from detailed activity response
  start_latlng?: [number, number] | null;
  map?: { summary_polyline?: string | null } | null;
  location_city?: string | null;
  location_state?: string | null;
  location_country?: string | null;
  timezone?: string; // e.g., "(GMT-06:00) America/Chicago"
  // Photos from detailed activity response
  photos?: {
    primary?: {
      urls?: Record<string, string>; // e.g. { "100": "url", "600": "url" }
    };
    count?: number;
  };
}

export interface MappedActivityData {
  activityTypeId: Id<"activityTypes">;
  loggedDate: string;
  localTime: string | null; // "HH:MM" from start_date_local
  timezone: string | null; // IANA timezone extracted from Strava's timezone field
  locationCity: string | null;
  locationState: string | null;
  locationCountry: string | null;
  startLatlng: [number, number] | null;
  metrics: Record<string, unknown>;
  notes: string | null;
  imageUrl: string | null;
  stravaPhotoUrls: string[]; // All photo URLs extracted from Strava
  source: "strava";
  externalId: string;
  externalData: Record<string, unknown>;
}

/**
 * Maps a Strava activity to our activity format
 */
/**
 * Extract photo URLs from a Strava activity's photos field.
 * Returns the largest available URL for the primary photo, and all available URLs.
 */
function extractStravaPhotos(stravaActivity: StravaActivity): {
  primaryUrl: string | null;
  allUrls: string[];
} {
  const photos = stravaActivity.photos;
  if (!photos || (!photos.count && !photos.primary)) {
    return { primaryUrl: null, allUrls: [] };
  }

  const primaryUrls = photos.primary?.urls;
  if (!primaryUrls) {
    return { primaryUrl: null, allUrls: [] };
  }

  // Get the largest resolution URL (highest numeric key)
  const sortedKeys = Object.keys(primaryUrls).sort(
    (a, b) => Number(b) - Number(a)
  );
  const primaryUrl = sortedKeys.length > 0 ? primaryUrls[sortedKeys[0]] : null;
  const allUrls = primaryUrl ? [primaryUrl] : [];

  return { primaryUrl, allUrls };
}

/**
 * Extract IANA timezone from Strava's timezone field.
 * Strava returns e.g. "(GMT-06:00) America/Chicago" — we extract "America/Chicago".
 */
function extractStravaTimezone(stravaTz?: string): string | null {
  if (!stravaTz) return null;
  const match = stravaTz.match(/\)\s*(.+)$/);
  return match ? match[1] : null;
}

/**
 * Extract local time "HH:MM" from Strava's start_date_local ISO string.
 */
function extractLocalTime(startDateLocal?: string): string | null {
  if (!startDateLocal) return null;
  const match = startDateLocal.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : null;
}

/**
 * Strip large fields from a Strava API response before storing as externalData.
 * Uses a whitelist so any new large fields Strava adds won't bloat storage.
 * Reduces per-activity storage from 50-200KB to ~1-2KB.
 */
const STRAVA_KEEP_FIELDS = [
  "id", "name", "type", "sport_type", "workout_type",
  "start_date", "start_date_local", "timezone",
  "elapsed_time", "moving_time",
  "distance",
  "average_speed", "max_speed",
  "average_heartrate", "max_heartrate",
  "total_elevation_gain",
  "kudos_count", "achievement_count", "athlete_count",
  "photo_count", "total_photo_count",
  "photos",
  "private", "flagged",
  "trainer", "commute", "manual",
] as const;

function sanitizeStravaExternalData(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const key of STRAVA_KEEP_FIELDS) {
    if (key in raw) {
      sanitized[key] = raw[key];
    }
  }
  // The simplified route is enough to draw a map; the full one can be very large.
  const route = encodedRoute(raw);
  if (route) sanitized.map = { summary_polyline: route };
  return sanitized;
}

/** The route in a stored or incoming provider payload, as an encoded polyline. */
export function encodedRoute(
  externalData: { map?: { summary_polyline?: unknown } | null } | null | undefined,
): string | null {
  const route = externalData?.map?.summary_polyline;
  return typeof route === "string" && route ? route : null;
}

export function mapStravaActivity(
  stravaActivity: StravaActivity,
  activityTypeId: Id<"activityTypes">,
  metricMapping?: MetricMappingConfig
): MappedActivityData {
  // Use the activity's local date when available to get the correct calendar day
  const loggedDate = (stravaActivity.start_date_local ?? stravaActivity.start_date).split("T")[0];

  const metrics = workoutMetrics(stravaActivity, metricMapping);
  // Add heart rate data if available
  if (stravaActivity.average_heartrate) {
    metrics.average_heartrate = stravaActivity.average_heartrate;
  }
  if (stravaActivity.max_heartrate) {
    metrics.max_heartrate = stravaActivity.max_heartrate;
  }
  // Add elevation if available
  if (stravaActivity.total_elevation_gain) {
    metrics.elevation_gain_m = stravaActivity.total_elevation_gain;
  }
  // Activity-specific metrics
  if (isRunningActivity(stravaActivity)) {
    addRunningMetrics(metrics, stravaActivity);
  } else if (isCyclingActivity(stravaActivity)) {
    addCyclingMetrics(metrics, stravaActivity);
  } else if (isSwimmingActivity(stravaActivity)) {
    addSwimmingMetrics(metrics, stravaActivity);
  }


  // Extract photo URLs from Strava activity
  const { primaryUrl, allUrls } = extractStravaPhotos(stravaActivity);

  // Extract location & time context
  const localTime = extractLocalTime(stravaActivity.start_date_local);
  const timezone = extractStravaTimezone(stravaActivity.timezone);
  const startLatlng = stravaActivity.start_latlng && stravaActivity.start_latlng.length === 2
    ? stravaActivity.start_latlng
    : null;

  return {
    activityTypeId,
    loggedDate,
    localTime,
    timezone,
    locationCity: stravaActivity.location_city ?? null,
    locationState: stravaActivity.location_state ?? null,
    locationCountry: stravaActivity.location_country ?? null,
    startLatlng,
    metrics,
    notes: stravaActivity.name,
    imageUrl: primaryUrl,
    stravaPhotoUrls: allUrls,
    source: "strava",
    externalId: stravaActivity.id.toString(),
    externalData: sanitizeStravaExternalData(
      stravaActivity as unknown as Record<string, unknown>,
    ),
  };
}

function isRunningActivity(activity: StravaActivity): boolean {
  return (
    ["Run", "TrailRun", "VirtualRun"].includes(activity.sport_type) ||
    ["Run", "TrailRun", "VirtualRun"].includes(activity.type)
  );
}

function isCyclingActivity(activity: StravaActivity): boolean {
  return (
    ["Ride", "VirtualRide", "EBikeRide"].includes(activity.sport_type) ||
    ["Ride", "VirtualRide", "EBikeRide"].includes(activity.type)
  );
}

function isSwimmingActivity(activity: StravaActivity): boolean {
  return (
    ["Swim"].includes(activity.sport_type) ||
    ["Swim"].includes(activity.type)
  );
}

function addRunningMetrics(
  metrics: Record<string, unknown>,
  activity: StravaActivity
): void {
  if (activity.distance && activity.elapsed_time) {
    metrics.average_pace_min_per_km = calculateRunningPace(
      activity.distance,
      activity.elapsed_time
    );
  }
}

function addCyclingMetrics(
  metrics: Record<string, unknown>,
  activity: StravaActivity
): void {
  if (activity.average_speed) {
    metrics.average_speed_kmh = convertSpeedToKmh(activity.average_speed);
  }
}

function addSwimmingMetrics(
  metrics: Record<string, unknown>,
  activity: StravaActivity
): void {
  if (activity.distance && activity.moving_time) {
    metrics.average_pace_min_per_100m = calculateSwimmingPace(
      activity.distance,
      activity.moving_time
    );
  }
}

function calculateRunningPace(distanceMeters: number, timeSeconds: number): string {
  const distanceKm = distanceMeters / 1000;
  const paceSecondsPerKm = timeSeconds / distanceKm;
  const minutes = Math.floor(paceSecondsPerKm / 60);
  const seconds = Math.round(paceSecondsPerKm % 60);
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function calculateSwimmingPace(distanceMeters: number, timeSeconds: number): string {
  const distance100m = distanceMeters / 100;
  const pacePer100m = timeSeconds / distance100m;
  const minutes = Math.floor(pacePer100m / 60);
  const seconds = Math.round(pacePer100m % 60);
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function convertSpeedToKmh(speedMs: number): string {
  const speedKmh = speedMs * 3.6;
  return speedKmh.toFixed(1);
}
