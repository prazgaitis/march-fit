"use client";

import { useEffect, useState } from "react";

import { getChallengePhase, phaseBoardRow, phaseLabel } from "@/lib/challenge-phase";
import { formatDateOnlyFromLocalDate, formatDateRange } from "@/lib/date-only";
import { FlipBoard, type StatusTone } from "./flip-board";

/** Scoreboard whose last row counts down to, or through, a challenge. */
export function CountdownBoard({
  words = [],
  startDate,
  endDate,
  today: serverToday,
  framed = true,
  headerLabel,
  className,
}: {
  words?: string[];
  startDate: string;
  endDate: string;
  today: string;
  framed?: boolean;
  headerLabel?: string;
  className?: string;
}) {
  // The server guesses the date; switch to the visitor's own once loaded.
  const [today, setToday] = useState(serverToday);
  useEffect(() => setToday(formatDateOnlyFromLocalDate(new Date())), []);

  const phase = getChallengePhase({ startDate, endDate }, today);
  const tone: StatusTone =
    phase.status === "active" ? "emerald" : phase.status === "upcoming" ? "amber" : "zinc";

  const statusText =
    headerLabel ??
    (phase.status === "active"
      ? `Live · ${phaseLabel(phase)}`
      : phase.status === "upcoming"
        ? phaseLabel(phase)
        : "Challenge complete");

  return (
    <FlipBoard
      rows={[...words, phaseBoardRow(phase)]}
      label={[words.join(" "), phaseLabel(phase)].filter(Boolean).join(", ")}
      framed={framed}
      headerLeft={statusText}
      headerRight={formatDateRange(startDate, endDate)}
      statusTone={tone}
      className={className}
    />
  );
}
