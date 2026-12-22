interface ScoringConfig {
  type?: string;
  unit?: string;
  pointsPerUnit?: number;
  basePoints?: number;
  points?: number;
  fixedPoints?: number;
  dailyFreeUnits?: number;
  tiers?: Array<{ points: number }>;
  variants?: Record<string, { points?: number }>;
}

export interface ScoredActivity {
  _id: string;
  name: string;
  isNegative: boolean;
  scoringConfig: unknown;
  bonusThresholds?: Array<{ metric: string; threshold: number }>;
}

const SINGULAR: Record<string, string> = {
  miles: "mile",
  kilometers: "km",
  minutes: "minute",
  hours: "hour",
  drinks: "drink",
  circuits: "circuit",
  burpees: "burpee",
  horses: "horse",
  count: "time",
};

function singular(unit: string): string {
  const spaced = unit.replace(/_/g, " ");
  return SINGULAR[spaced] ?? spaced.replace(/s$/, "");
}

/** Plain-language scoring, or null for types nobody logs directly (game bonuses). */
export function describeScoring(activity: ScoredActivity): string | null {
  const config = (activity.scoringConfig ?? {}) as ScoringConfig;
  const sign = activity.isNegative ? "−" : "";

  if (config.type === "unit_based" && config.unit && config.pointsPerUnit) {
    const rate = `${sign}${config.pointsPerUnit} per ${singular(config.unit)}`;
    if (config.dailyFreeUnits === 1) return `${rate} after the first`;
    return config.dailyFreeUnits ? `${rate} after ${config.dailyFreeUnits}` : rate;
  }

  const options = [
    ...(config.tiers ?? []).map((tier) => tier.points),
    ...Object.values(config.variants ?? {}).map((variant) => variant.points ?? 0),
  ];
  const best = Math.max(0, ...options);
  if (best > 0) return `up to ${best}`;

  if (config.type === "variable" || config.type === "fixed") return null;
  const flat = config.fixedPoints ?? config.points ?? config.basePoints ?? 0;
  return flat > 0 ? `${sign}${flat}` : null;
}

export interface CalculatorActivity {
  id: string;
  name: string;
  unit: string;
  pointsPerUnit: number;
  step: number;
  max: number;
  start: number;
}

const CALCULATOR_UNITS = new Set(["miles", "kilometers", "minutes"]);

/**
 * Activities simple enough to preview as amount × rate. The range stops short of
 * any distance bonus, so the preview always matches what logging would score.
 */
export function getCalculatorActivities(activities: ScoredActivity[]): CalculatorActivity[] {
  return activities.flatMap((activity) => {
    const config = (activity.scoringConfig ?? {}) as ScoringConfig;
    const { unit, pointsPerUnit } = config;
    if (
      activity.isNegative ||
      config.type !== "unit_based" ||
      !unit ||
      !pointsPerUnit ||
      config.basePoints ||
      config.dailyFreeUnits ||
      !CALCULATOR_UNITS.has(unit)
    ) {
      return [];
    }

    const step = unit === "minutes" ? 5 : pointsPerUnit > 20 ? 0.25 : 0.5;
    const toStep = (amount: number) => Math.max(step, Math.floor(amount / step) * step);
    const firstBonus = Math.min(
      Infinity,
      ...(activity.bonusThresholds ?? []).map((bonus) => bonus.threshold),
    );
    const max = toStep(Math.min(90 / pointsPerUnit, firstBonus - step));

    return [
      {
        id: activity._id,
        name: activity.name,
        unit,
        pointsPerUnit,
        step,
        max,
        start: Math.min(max, toStep(30 / pointsPerUnit)),
      },
    ];
  });
}

export function formatAmount(amount: number, unit: string): string {
  return `${amount} ${amount === 1 ? singular(unit) : unit === "kilometers" ? "km" : unit}`;
}

export function formatPrice(cents: number, currency = "usd"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
