/** Hi-Intensity means the whole workout averaged above this share of max heart rate. */
export const HIGH_INTENSITY_SHARE = 0.75;

export const MAX_HEART_RATE_LIMITS = { min: 120, max: 230 };

/** Decades people can pick. 10 means under 20, 80 means 80 or older. */
export const AGE_DECADES = [10, 20, 30, 40, 50, 60, 70, 80];

/** Exact ages were stored before, so always round down before showing or using one. */
export function ageDecade(age: number | undefined): number | null {
  if (age === undefined || !Number.isFinite(age)) return null;
  return Math.min(80, Math.max(10, Math.floor(age / 10) * 10));
}

export function ageDecadeLabel(decade: number): string {
  if (decade <= 10) return "Under 20";
  return decade >= 80 ? "80 or older" : `${decade}s`;
}

/** 220 minus age, across the decade. */
export function suggestedMaxHeartRate(decade: number) {
  return { low: 220 - (decade + 9), high: 220 - decade };
}

export function isHighIntensity(average?: number, max?: number | null): boolean {
  return !!average && !!max && average > max * HIGH_INTENSITY_SHARE;
}
