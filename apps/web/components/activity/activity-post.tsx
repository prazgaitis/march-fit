import type { ReactNode } from "react";
import type { ActivityStat } from "@/lib/activity-summary";
import { formatPoints } from "@/lib/points";
import { cn } from "@/lib/utils";

export function ActivityHeading({
  title,
  subtitle,
  size = "feed",
  badge,
}: {
  title: string;
  subtitle?: string | null;
  size?: "feed" | "page";
  badge?: ReactNode;
}) {
  const Tag = size === "page" ? "h1" : "h2";
  return (
    <div>
      <Tag
        className={cn(
          "break-words font-bold leading-tight tracking-tight text-foreground",
          size === "page" ? "text-2xl" : "text-xl",
        )}
      >
        {title}
        {badge}
      </Tag>
      {subtitle && (
        <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>
      )}
    </div>
  );
}

/** Points sit after the first two numbers, so a feed post and its page line up. */
export function ActivityStats({
  stats,
  points,
  isNegative,
  className,
}: {
  stats: ActivityStat[];
  points: number;
  isNegative?: boolean;
  className?: string;
}) {
  const negative = isNegative || points < 0;
  const cells = [
    ...stats.slice(0, 2),
    {
      label: "Points",
      value: `${isNegative && points > 0 ? "-" : ""}${formatPoints(points, 2)}`,
      tone: negative ? "text-red-500" : "text-gold",
    },
    ...stats.slice(2),
  ];
  return (
    <dl className={cn("grid grid-cols-3 gap-x-3 gap-y-3.5", className)}>
      {cells.map((cell) => (
        <div key={cell.label} className="min-w-0">
          <dt className="truncate text-xs text-muted-foreground">
            {cell.label}
          </dt>
          <dd
            className={cn(
              "text-lg font-semibold leading-snug tabular-nums",
              "tone" in cell ? cell.tone : "text-foreground",
            )}
          >
            {cell.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function PointsBreakdown({
  lines,
  total,
}: {
  lines: { label: string; points: number }[];
  total: number;
}) {
  if (!lines.length) return null;
  return (
    <section className="text-sm">
      <h2 className="mb-1 text-base font-semibold">Points</h2>
      {lines.map((line, index) => (
        <p
          key={index}
          className="flex justify-between gap-4 py-1.5 text-muted-foreground"
        >
          <span>{line.label}</span>
          <span className="tabular-nums">{formatPoints(line.points, 2)}</span>
        </p>
      ))}
      <p className="flex justify-between gap-4 border-t border-border pt-2 font-semibold">
        <span>Total</span>
        <span className="tabular-nums text-gold">{formatPoints(total, 2)}</span>
      </p>
    </section>
  );
}
