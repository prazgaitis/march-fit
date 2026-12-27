import { describe, expect, it } from "vitest";
import { SUS_REVIEW_SCORE, susScore, type SusInput } from "../../../../packages/backend/lib/susScore";

const DAY = 24 * 60 * 60 * 1000;
const score = (over: Partial<SusInput>) =>
  susScore({
    source: "manual",
    pointsEarned: 30,
    metrics: { minutes: 50 },
    loggedDate: 100 * DAY,
    createdAt: 100 * DAY,
    activityType: { name: "Hi-Intensity Cardio" },
    streakMinPoints: 10,
    dayPoints: over.pointsEarned ?? 30,
    ...over,
  });

describe("sus score", () => {
  it("is 0 for an ordinary workout and for penalties", () => {
    expect(score({})).toEqual({ score: 0, reasons: [] });
    expect(score({ pointsEarned: 200, activityType: { name: "Drinks", isNegative: true } }).score).toBe(0);
  });

  it("picks out long high intensity with no heart rate", () => {
    const long = { pointsEarned: 81, metrics: { minutes: 90 } };
    expect(score(long).score).toBeGreaterThanOrEqual(SUS_REVIEW_SCORE);
    expect(score({ ...long, source: "strava" }).score).toBeLessThan(SUS_REVIEW_SCORE);
  });

  it("uses heart rate only when the member's maximum is known", () => {
    const metrics = { minutes: 50, average_heartrate: 120 };
    expect(score({ metrics }).reasons).toEqual([]);
    expect(score({ metrics, maxHeartRate: 190 }).reasons).toEqual(["High intensity, but heart rate averaged 120"]);
    expect(score({ metrics, maxHeartRate: 150 }).reasons).toEqual([]);
  });

  it("fits the challenge's own point scale", () => {
    expect(score({ pointsEarned: 100 }).score).toBeGreaterThan(0);
    expect(score({ pointsEarned: 100, streakMinPoints: 50 }).score).toBe(0);
  });

  it("notices late entries and very big days", () => {
    expect(score({ createdAt: 104 * DAY }).reasons).toEqual(["Logged 4 days later"]);
    expect(score({ dayPoints: 160 }).reasons).toEqual(["160 points logged that day"]);
  });
});
