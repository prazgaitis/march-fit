import { dateOnlyToUtcMs } from "./date-only";

const DAY_MS = 24 * 60 * 60 * 1000;

export type ChallengePhase =
  | { status: "upcoming"; daysToGo: number }
  | { status: "active"; day: number; totalDays: number }
  | { status: "ended" };

interface ChallengeDates {
  startDate: string;
  endDate: string;
}

/** Where a challenge stands on a local calendar date (`YYYY-MM-DD`). */
export function getChallengePhase(
  { startDate, endDate }: ChallengeDates,
  today: string,
): ChallengePhase {
  const now = dateOnlyToUtcMs(today);
  const start = dateOnlyToUtcMs(startDate);
  const end = dateOnlyToUtcMs(endDate);

  if (now < start) {
    return { status: "upcoming", daysToGo: Math.round((start - now) / DAY_MS) };
  }
  if (now > end) return { status: "ended" };
  return {
    status: "active",
    day: Math.round((now - start) / DAY_MS) + 1,
    totalDays: Math.round((end - start) / DAY_MS) + 1,
  };
}

/** The phase as one seven-character scoreboard row. */
export function phaseBoardRow(phase: ChallengePhase): string {
  if (phase.status === "ended") return " FINAL ";
  if (phase.status === "active") return `DAY ${String(phase.day).padStart(3)}`;
  if (phase.daysToGo === 1) return " 1 DAY ";
  return `${String(Math.min(phase.daysToGo, 999)).padEnd(3)}DAYS`;
}

export function phaseLabel(phase: ChallengePhase): string {
  if (phase.status === "ended") return "Finished";
  if (phase.status === "active") return `Day ${phase.day} of ${phase.totalDays}`;
  return phase.daysToGo === 1 ? "Starts tomorrow" : `${phase.daysToGo} days to go`;
}

/**
 * Where a signed-in person should land: the challenge they're playing now, the
 * next one they've joined, one they could join, then their most recent.
 */
export function chooseHomePath(
  joined: Array<{ id: string } & ChallengeDates>,
  featured: { id: string } | null,
  today: string,
): string {
  const byStart = [...joined].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const active = byStart.filter((c) => c.startDate <= today && c.endDate >= today).at(-1);
  const upcoming = byStart.find((c) => c.startDate > today);

  const current = active ?? upcoming;
  if (current) return `/challenges/${current.id}/dashboard`;
  if (featured) return `/challenges/${featured.id}`;

  const latest = byStart.at(-1);
  return latest ? `/challenges/${latest.id}/dashboard` : "/challenges";
}
