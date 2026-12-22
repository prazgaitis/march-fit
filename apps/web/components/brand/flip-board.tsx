"use client";

import { useState, type ReactNode } from "react";
import { Alfa_Slab_One } from "next/font/google";

import { cn } from "@/lib/utils";
import styles from "./flip-board.module.css";

const slab = Alfa_Slab_One({ weight: "400", subsets: ["latin"] });

// Same interim characters as the split-flap board in the iPhone app.
const INTERIM = "3170426";
const STAGGER_MS = 48;

function Flap({
  char,
  index,
  row,
  startStill,
}: {
  char: string;
  index: number;
  row: number;
  startStill: boolean;
}) {
  const [flip, setFlip] = useState({
    from: startStill || char === " " ? char : INTERIM[index % INTERIM.length],
    to: char,
    turn: 0,
  });

  // Turn from whatever was showing to the new character.
  if (flip.to !== char) setFlip({ from: flip.to, to: char, turn: flip.turn + 1 });

  const { from, to, turn } = flip;
  const still = from === to;
  const delay = turn === 0 ? row * 150 + index * STAGGER_MS : index * STAGGER_MS;

  return (
    <span className={styles.tile} style={{ "--flap-delay": `${delay}ms` } as React.CSSProperties}>
      <Half char={to} side="top" />
      <Half char={still ? to : from} side="bottom" />
      {!still && (
        <span key={turn}>
          <Half char={from} side="top" className={styles.fall} />
          <Half char={to} side="bottom" className={styles.land} />
        </span>
      )}
      <span className={styles.seam} />
      <span className={styles.hingeLeft} aria-hidden />
      <span className={styles.hingeRight} aria-hidden />
    </span>
  );
}

function Half({
  char,
  side,
  className,
}: {
  char: string;
  side: "top" | "bottom";
  className?: string;
}) {
  return (
    <span className={cn(styles.half, styles[side], className)}>
      <span className={cn(styles.glyph, (char === "M" || char === "W") && styles.wide)}>
        {char}
      </span>
    </span>
  );
}

export type StatusTone = "amber" | "emerald" | "zinc";

const dotColor: Record<StatusTone, string> = {
  amber: "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]",
  emerald: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]",
  zinc: "bg-zinc-500",
};

/** Split-flap scoreboard. Size it by setting the width of its container. */
export function FlipBoard({
  rows,
  label,
  still = false,
  compact = false,
  framed = false,
  headerLeft,
  headerRight,
  statusTone = "amber",
  className,
}: {
  rows: string[];
  label: string;
  /** Skip the opening flip. */
  still?: boolean;
  /** Hide metallic hinges for tiny icon sizes. */
  compact?: boolean;
  /** Wrap tiles in a machined dark anodized aluminum housing. */
  framed?: boolean;
  /** Optional left status label inside the housing header. */
  headerLeft?: ReactNode;
  /** Optional right metadata inside the housing header. */
  headerRight?: ReactNode;
  statusTone?: StatusTone;
  className?: string;
}) {
  const columns = Math.max(...rows.map((row) => row.length));

  const grid = (
    <div
      role="img"
      aria-label={label}
      className={cn(styles.board, slab.className, compact && styles.compact, !framed && className)}
      style={{ "--columns": columns } as React.CSSProperties}
    >
      {rows.map((row, rowIndex) =>
        Array.from(row.padEnd(columns)).map((char, index) => (
          <Flap
            key={`${rowIndex}-${index}`}
            char={char}
            index={index}
            row={rowIndex}
            startStill={still}
          />
        )),
      )}
    </div>
  );

  if (!framed) return grid;

  return (
    <div className={cn(styles.housing, className)}>
      {(headerLeft || headerRight) && (
        <div className="mb-2.5 flex items-center justify-between gap-3 px-1.5">
          <div className="flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-300">
            <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotColor[statusTone])} />
            <span className="truncate">{headerLeft}</span>
          </div>
          {headerRight && (
            <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.12em] text-zinc-500">
              {headerRight}
            </span>
          )}
        </div>
      )}
      <div className={styles.well}>{grid}</div>
    </div>
  );
}
