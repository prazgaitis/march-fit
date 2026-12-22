"use client";

import { useEffect, useState } from "react";

import { getChallengePhase, phaseBoardRow, phaseLabel } from "@/lib/challenge-phase";
import { formatDateOnlyFromLocalDate } from "@/lib/date-only";
import { FlipBoard } from "./flip-board";

/** Scoreboard whose last row counts down to, or through, a challenge. */
export function CountdownBoard({
  words = [],
  startDate,
  endDate,
  today: serverToday,
  className,
}: {
  words?: string[];
  startDate: string;
  endDate: string;
  today: string;
  className?: string;
}) {
  // The server guesses the date; switch to the visitor's own once loaded.
  const [today, setToday] = useState(serverToday);
  useEffect(() => setToday(formatDateOnlyFromLocalDate(new Date())), []);

  const phase = getChallengePhase({ startDate, endDate }, today);

  return (
    <FlipBoard
      rows={[...words, phaseBoardRow(phase)]}
      label={[words.join(" "), phaseLabel(phase)].filter(Boolean).join(", ")}
      className={className}
    />
  );
}
