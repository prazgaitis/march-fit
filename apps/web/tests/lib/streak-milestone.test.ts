import { expect, test } from "vitest";

import { streakMilestone } from "@/lib/streak-milestone";

test("celebrates each full week, once", () => {
  expect(streakMilestone({ currentStreak: 7, days: 1 })).toBe(7);
  expect(streakMilestone({ currentStreak: 14, days: 1 })).toBe(14);
  // A second workout the same day leaves the streak unchanged.
  expect(streakMilestone({ currentStreak: 7, days: 0 })).toBeNull();
  expect(streakMilestone({ currentStreak: 6, days: 1 })).toBeNull();
  // Losing a streak also counts as a change.
  expect(streakMilestone({ currentStreak: 0, days: 1 })).toBeNull();
});
