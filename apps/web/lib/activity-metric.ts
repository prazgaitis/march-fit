// Helper to format metric values with units
export function formatMetricValue(
  metrics: Record<string, unknown> | undefined,
  scoringConfig: Record<string, unknown> | undefined,
): string | null {
  if (!metrics || !scoringConfig) return null;

  const unit = scoringConfig.unit as string | undefined;
  if (!unit) return null;

  const value = metrics[unit];
  if (value === undefined || value === null) return null;

  const numValue = Number(value);
  if (!Number.isFinite(numValue)) return null;

  // Format based on unit type
  const unitLabels: Record<string, string> = {
    miles: "mi",
    kilometers: "km",
    km: "km",
    minutes: "min",
    hours: "hr",
    drinks: "drinks",
    completion: "",
    completions: "",
  };

  const label = unitLabels[unit] || unit;
  const formatted =
    numValue % 1 === 0 ? numValue.toString() : numValue.toFixed(1);

  return label ? `${formatted} ${label}` : formatted;
}
