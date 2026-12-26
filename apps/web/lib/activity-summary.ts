import {
  formatDateOnlyFromUtcMs,
  formatDateShortFromDateOnly,
} from "./date-only";
import { parseEditorContent } from "./rich-text-utils";

export type ActivityStat = { label: string; value: string };

type Summarized = {
  metrics?: Record<string, unknown> | null;
  notes?: string | null;
  source?: string;
  pointsEarned?: number;
  triggeredBonuses?: { description: string; bonusPoints: number }[] | null;
};
type SummarizedType = {
  name?: string | null;
  scoringConfig?: Record<string, unknown> | null;
} | null;

const KM_PER_MILE = 1.609344;
const SHORT_UNITS: Record<string, string> = {
  miles: "mi",
  kilometers: "km",
  minutes: "min",
  hours: "hr",
};
const HIDDEN_UNITS = new Set(["completion", "completions"]);

function number(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function formatMinutes(total: number): string {
  const seconds = Math.round(total * 60);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  if (m) return s ? `${m}m ${s}s` : `${m} min`;
  return `${s}s`;
}

const trim = (value: number, digits = 2) =>
  value.toLocaleString("en-US", { maximumFractionDigits: digits });

/** "6:15" minutes per kilometre, in the unit the distance is shown in. */
function formatPace(perKm: unknown, miles: boolean): string | null {
  const match = typeof perKm === "string" && /^(\d+):(\d{1,2})$/.exec(perKm);
  if (!match) return null;
  const seconds = Math.round(
    (Number(match[1]) * 60 + Number(match[2])) * (miles ? KM_PER_MILE : 1),
  );
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} ${miles ? "/mi" : "/km"}`;
}

/** What a workout measured. The first two are the ones to show in a feed. */
export function activityStats(
  activity: Summarized,
  type: SummarizedType,
): ActivityStat[] {
  const metrics = activity.metrics ?? {};
  const unit = type?.scoringConfig?.unit as string | undefined;
  const metric = unit === "kilometers" || unit === "km";
  const headline: (ActivityStat & { scored: boolean })[] = [];

  const distance = metric
    ? (number(metrics[unit!]) ?? number(metrics.distance_km))
    : (number(metrics.miles) ?? number(metrics.distance_miles));
  if (distance)
    headline.push({
      label: "Distance",
      value: `${trim(distance)} ${metric ? "km" : "mi"}`,
      scored: metric || unit === "miles",
    });

  const timed =
    unit === "minutes" || unit === "hours" || unit === "duration_seconds";
  const seconds = number(metrics.duration_seconds);
  const hours = number(metrics.hours);
  const minutes =
    unit === "hours" && hours
      ? hours * 60
      : unit === "duration_seconds" && seconds
        ? seconds / 60
        : // Points for time use the elapsed minutes, so show the ones that were scored.
          ((unit === "minutes" ? null : number(metrics.moving_minutes)) ??
          number(metrics.minutes) ??
          (seconds ? seconds / 60 : null));
  if (minutes)
    headline.push({
      label: "Time",
      value: formatMinutes(minutes),
      scored: timed,
    });

  const known = metric || timed || unit === "miles";
  if (unit && !known && !HIDDEN_UNITS.has(unit) && number(metrics[unit])) {
    const name = unit.replace(/_/g, " ");
    headline.push({
      label: name.charAt(0).toUpperCase() + name.slice(1),
      value: trim(metrics[unit] as number),
      scored: true,
    });
  }

  // Whatever earned the points is never pushed out of the first two.
  if (headline.length > 2)
    headline.sort((a, b) => Number(b.scored) - Number(a.scored));

  const more: (ActivityStat | null)[] = [];
  const pace = distance
    ? formatPace(metrics.average_pace_min_per_km, !metric)
    : null;
  if (pace) more.push({ label: "Pace", value: pace });
  const speed = Number(metrics.average_speed_kmh);
  if (speed > 0)
    more.push({
      label: "Avg speed",
      value: metric
        ? `${trim(speed, 1)} km/h`
        : `${trim(speed / KM_PER_MILE, 1)} mph`,
    });
  if (typeof metrics.average_pace_min_per_100m === "string")
    more.push({
      label: "Pace",
      value: `${metrics.average_pace_min_per_100m} /100m`,
    });
  const heart = number(metrics.average_heartrate);
  if (heart)
    more.push({ label: "Avg heart rate", value: `${Math.round(heart)} bpm` });
  const climb = number(metrics.elevation_gain_m);
  if (climb)
    more.push({
      label: "Elevation",
      value: metric ? `${trim(climb, 0)} m` : `${trim(climb * 3.28084, 0)} ft`,
    });

  return [
    ...headline.map(({ label, value }) => ({ label, value })),
    ...more.filter((stat): stat is ActivityStat => stat !== null),
  ];
}

/** Imported workouts keep the name they were given; everything else is named by its type. */
export function activityTitle(
  activity: Summarized,
  type: SummarizedType,
): { title: string; subtitle: string | null; notesAreTitle: boolean } {
  const name = type?.name ?? "Workout";
  const notes = activity.notes?.trim();
  if (
    activity.source !== "strava" ||
    !notes ||
    notes.length > 80 ||
    notes.includes("\n") ||
    parseEditorContent(notes)?.type === "doc"
  )
    return { title: name, subtitle: null, notesAreTitle: false };
  return {
    title: notes,
    subtitle: notes.toLowerCase() === name.toLowerCase() ? null : name,
    notesAreTitle: true,
  };
}

/** How the points add up. Empty when there is nothing the total doesn't already say. */
export function pointsBreakdown(
  activity: Summarized,
  type: SummarizedType,
): { label: string; points: number }[] {
  const total = activity.pointsEarned ?? 0;
  const bonuses = activity.triggeredBonuses ?? [];
  const base =
    total - bonuses.reduce((sum, bonus) => sum + bonus.bonusPoints, 0);
  const config = type?.scoringConfig ?? {};
  const unit = config.unit as string | undefined;
  const rate = number(config.pointsPerUnit);
  const amount = unit ? number(activity.metrics?.[unit]) : null;
  const multiplied =
    rate && amount && rate !== 1 && Math.abs(rate * amount - base) < 0.02
      ? `${trim(amount)} ${SHORT_UNITS[unit!] ?? unit!.replace(/_/g, " ")} × ${trim(rate)}`
      : null;
  if (!bonuses.length && !multiplied) return [];
  return [
    { label: multiplied ?? "Workout", points: base },
    ...bonuses.map((bonus) => ({
      label: bonus.description,
      points: bonus.bonusPoints,
    })),
  ];
}

const SOURCES: Record<string, string> = {
  strava: "Strava",
  apple_health: "Apple Health",
};

/** "Today at 9:12 AM · Strava". `today` is the viewer's own calendar date. */
export function activityWhen(
  activity: { loggedDate: number; localTime?: string; source?: string },
  today: string,
): string {
  const day = formatDateOnlyFromUtcMs(activity.loggedDate);
  const yesterday = formatDateOnlyFromUtcMs(Date.parse(today) - 86_400_000);
  const date =
    day === today
      ? "Today"
      : day === yesterday
        ? "Yesterday"
        : formatDateShortFromDateOnly(day);
  const [hour, minute] = (activity.localTime ?? "").split(":").map(Number);
  const time =
    Number.isFinite(hour) && Number.isFinite(minute)
      ? ` at ${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`
      : "";
  const source = activity.source && SOURCES[activity.source];
  return `${date}${time}${source ? ` · ${source}` : ""}`;
}
