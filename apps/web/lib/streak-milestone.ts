/** The streak length, when logging this activity just completed another full week of it. */
export function streakMilestone(update: { currentStreak: number; days: number }): number | null {
  const { currentStreak, days } = update;
  return days > 0 && currentStreak > 0 && currentStreak % 7 === 0 ? currentStreak : null;
}
