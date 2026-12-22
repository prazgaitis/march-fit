"use client";

import { useId, useState } from "react";

import { FlipBoard } from "@/components/brand/flip-board";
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

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_26rem] lg:items-center lg:gap-16">
      <div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Activity">
          {activities.map((activity) => (
            <button
              key={activity.id}
              type="button"
              aria-pressed={activity.id === selected.id}
              onClick={() => {
                setSelected(activity);
                setAmount(activity.start);
              }}
              className={cn(
                "min-h-11 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
                activity.id === selected.id
                  ? "border-white bg-white text-black"
                  : "border-zinc-700 text-zinc-300 hover:border-zinc-400 hover:text-white",
              )}
            >
              {activity.name}
            </button>
          ))}
        </div>

        <label htmlFor={sliderId} className="mt-10 block text-3xl font-black sm:text-4xl">
          {amountLabel}
        </label>
        <input
          id={sliderId}
          type="range"
          min={selected.step}
          max={selected.max}
          step={selected.step}
          value={amount}
          aria-valuetext={amountLabel}
          onChange={(event) => setAmount(Number(event.target.value))}
          className="mt-4 h-11 w-full cursor-pointer accent-fuchsia-500"
        />
      </div>

      <div>
        <FlipBoard className="max-w-md" rows={[String(points).padStart(4)]} label={`${points} points`} />
        <p className="mt-4 text-zinc-400" aria-live="polite">
          {points} points, at {selected.pointsPerUnit} per{" "}
          {formatAmount(1, selected.unit).replace("1 ", "")}.
        </p>
      </div>
    </div>
  );
}
