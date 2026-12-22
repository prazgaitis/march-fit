/** Combine the shared challenge summary with one member's participation. */
export function memberStats(
  pointTotals: number[],
  participation: { totalPoints: number; currentStreak: number } | null,
) {
  const userPoints = participation?.totalPoints ?? 0;
  return {
    totalParticipants: pointTotals.length,
    totalPoints: pointTotals.reduce((sum, points) => sum + points, 0),
    userRank: participation
      ? pointTotals.filter((points) => points > userPoints).length + 1
      : null,
    userPoints,
    userStreak: participation?.currentStreak ?? 0,
  };
}
