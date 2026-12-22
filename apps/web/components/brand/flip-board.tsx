"use client";

import { useState } from "react";
import { Alfa_Slab_One } from "next/font/google";

import { cn } from "@/lib/utils";
import styles from "./flip-board.module.css";

const slab = Alfa_Slab_One({ weight: "400", subsets: ["latin"] });

// Same interim characters as the split-flap board in the iPhone app.
const INTERIM = "3170426";
const STAGGER_MS = 52;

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
  const delay = turn === 0 ? row * 160 + index * STAGGER_MS : index * STAGGER_MS;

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
    </span>
  );
}

function Half({ char, side, className }: { char: string; side: "top" | "bottom"; className?: string }) {
  return (
    <span className={cn(styles.half, styles[side], className)}>
      <span className={cn(styles.glyph, (char === "M" || char === "W") && styles.wide)}>{char}</span>
    </span>
  );
}

/** Split-flap scoreboard. Size it by setting the width of its container. */
export function FlipBoard({
  rows,
  label,
  still = false,
  className,
}: {
  rows: string[];
  label: string;
  /** Skip the opening flip. */
  still?: boolean;
  className?: string;
}) {
  const columns = Math.max(...rows.map((row) => row.length));

  return (
    <div
      role="img"
      aria-label={label}
      className={cn(styles.board, slab.className, className)}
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
}
