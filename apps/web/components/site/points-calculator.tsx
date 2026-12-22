"use client";

import { useId, useState } from "react";

import { formatAmount, type CalculatorActivity } from "@/lib/scoring-copy";
import { cn } from "@/lib/utils";

export function PointsCalculator({ activities }: { activities: CalculatorActivity[] }) {
  const sliderId = useId();
  const [selected, setSelected] = useState(
    () => activities.find((a) => /run/i.test(a.name)) ?? activities[0],
  );
  const [amount, setAmount] = useState(selected?.start ?? 0);

  if (!selected) return null;

  const points = Math.round(amount * selected.pointsPerUnit * 10) / 10;
  const amountLabel = formatAmount(amount, selected.unit);
  const unitLabel = formatAmount(1, selected.unit).replace("1 ", "");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Activity">
        {activities.map((activity) => {
          const active = activity.id === selected.id;
          return (
            <button
              key={activity.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setSelected(activity);
                setAmount(activity.start);
              }}
              className={cn(
                "h-9 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ECD078]",
                active
                  ? "border-[#ECD078] bg-[#ECD078] text-[#192030]"
                  : "border-[#F7F4F0]/10 bg-[#F7F4F0]/[0.03] text-[#9BA7BE] hover:border-[#F7F4F0]/22 hover:text-[#F7F4F0]",
              )}
            >
              {activity.name}
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 md:grid-cols-[1fr_200px] md:items-end md:gap-8">
        <div>
          <div className="flex items-baseline justify-between gap-4">
            <label htmlFor={sliderId} className="font-mono text-2xl font-semibold text-[#F7F4F0]">
              {amountLabel}
            </label>
            <span className="font-mono text-xs text-[#9BA7BE]">
              {selected.pointsPerUnit} pts / {unitLabel}
            </span>
          </div>

          <input
            id={sliderId}
            type="range"
            min={selected.step}
            max={selected.max}
            step={selected.step}
            value={amount}
            aria-valuetext={amountLabel}
            onChange={(event) => setAmount(Number(event.target.value))}
            className="mt-3 h-10 w-full cursor-pointer accent-[#ECD078]"
          />
        </div>

        <div className="rounded-xl border border-[#ECD078]/20 bg-[#ECD078]/[0.08] px-4 py-3.5 text-right">
          <div className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#ECD078]/80">
            Estimated score
          </div>
          <div className="mt-1 flex items-baseline justify-end gap-1.5">
            <span className="font-mono text-3xl font-bold text-[#ECD078] tabular-nums">
              {points}
            </span>
            <span className="font-mono text-xs text-[#ECD078]/75">pts</span>
          </div>
          <p className="sr-only" aria-live="polite">
            {points} points for {amountLabel}.
          </p>
        </div>
      </div>
    </div>
  );
}
