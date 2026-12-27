import { isHighIntensity } from "./heartRate";
import { isHighType } from "./importedWorkout";

/** Activities at or above this score are worth an admin's look. */
export const SUS_REVIEW_SCORE = 60;

export interface SusInput {
  source: string;
  pointsEarned: number;
  metrics?: unknown;
  loggedDate: number;
  createdAt: number;
  activityType: { name: string; isNegative?: boolean };
  /** What the challenge asks for in a day, so the score fits any point scale. */
  streakMinPoints: number;
  /** Everything the member has logged for that day, this activity included. */
  dayPoints: number;
  maxHeartRate?: number | null;
}

export interface SusScore {
  /** 0 (nothing unusual) to 100. */
  score: number;
  reasons: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
// An imported workout was recorded by a watch or phone, so it is rarely wrong.
const IMPORTED_SHARE = 0.4;

function duration(minutes: number) {
  const hours = Math.round(minutes / 6) / 10;
  return minutes < 120 ? `${Math.round(minutes)} minutes` : `${hours} hours`;
}

/**
 * How unusual an activity is, with the reasons. It says nothing about honesty:
 * long workouts are often real. The weights come from the activities admins
 * corrected in March 2026 (see tasks/flag-review.md).
 */
export function susScore(input: SusInput): SusScore {
  const { activityType, pointsEarned } = input;
  if (activityType.isNegative || pointsEarned <= 0) return { score: 0, reasons: [] };

  const metrics = (input.metrics ?? {}) as Record<string, unknown>;
  const minutes = Number(metrics.minutes ?? metrics.duration_minutes) || 0;
  const heartRate = Number(metrics.average_heartrate) || 0;
  const imported = input.source !== "manual";
  const perDay = input.streakMinPoints > 0 ? input.streakMinPoints : 10;
  const signals: Array<[weight: number, reason: string]> = [];

  const days = pointsEarned / perDay;
  if (days >= 5) {
    signals.push([days >= 8 ? 0.45 : 0.2, `Worth ${Math.round(days)} days of minimum points`]);
  }
  if (minutes >= 90) {
    signals.push([minutes >= 120 ? 0.4 : 0.2, `${duration(minutes)} long`]);
  }
  if (isHighType(activityType)) {
    if (heartRate && input.maxHeartRate) {
      if (!isHighIntensity(heartRate, input.maxHeartRate)) {
        signals.push([0.5, `High intensity, but heart rate averaged ${Math.round(heartRate)}`]);
      }
    } else if (!heartRate && !imported && minutes >= 60) {
      signals.push([minutes >= 90 ? 0.5 : 0.3, "Long high intensity with no heart rate"]);
    }
  }
  if (input.dayPoints >= perDay * 15 && input.dayPoints > pointsEarned) {
    signals.push([0.2, `${Math.round(input.dayPoints)} points logged that day`]);
  }
  const daysLate = Math.floor((input.createdAt - input.loggedDate) / DAY_MS);
  if (daysLate >= 3) signals.push([0.2, `Logged ${daysLate} days later`]);

  const chance = 1 - signals.reduce((rest, [weight]) => rest * (1 - weight), 1);
  return {
    score: Math.round(100 * chance * (imported ? IMPORTED_SHARE : 1)),
    reasons: signals.map(([, reason]) => reason),
  };
}
