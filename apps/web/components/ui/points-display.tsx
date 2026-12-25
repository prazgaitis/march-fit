import { formatPoints } from "@/lib/points";
import { cn } from "@/lib/utils";

interface PointsDisplayProps {
  points: number;
  isNegative?: boolean;
  decimals?: 0 | 1 | 2;
  size?: "sm" | "base" | "lg" | "xl";
  showSign?: boolean;
  showLabel?: boolean;
  className?: string;
}

const sizeClasses = {
  sm: "text-sm",
  base: "text-base",
  lg: "text-lg",
  xl: "text-2xl",
} as const;

export function PointsDisplay({
  points,
  isNegative,
  decimals = 2,
  size = "base",
  showSign = true,
  showLabel = true,
  className,
}: PointsDisplayProps) {
  const negative = isNegative ?? points < 0;
  const sign = showSign ? (negative && points >= 0 ? "-" : points > 0 ? "+" : "") : "";
  const formatted = formatPoints(points, decimals);

  return (
    <span
      className={cn(
        "font-semibold",
        sizeClasses[size],
        negative ? "text-red-500" : "text-gold",
        className,
      )}
    >
      {sign}
      {formatted}
      {showLabel && " pts"}
    </span>
  );
}
