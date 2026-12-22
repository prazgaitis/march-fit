import { describe, expect, it } from "vitest";

import { describeScoring, formatPrice, getCalculatorActivities } from "@/lib/scoring-copy";

const activity = (scoringConfig: unknown, extra = {}) => ({
  _id: "a",
  name: "Activity",
  isNegative: false,
  scoringConfig,
  ...extra,
});
const run = { type: "unit_based", unit: "miles", pointsPerUnit: 8 };

describe("describeScoring", () => {
  it.each([
    [activity(run), "8 per mile"],
    [activity({ type: "completion", fixedPoints: 50 }), "50"],
    [activity({ basePoints: 1, tiers: [{ points: 50 }, { points: 30 }] }), "up to 50"],
    [activity({ basePoints: 1, variants: { full: { points: 40 } } }), "up to 40"],
    [
      activity(
        { type: "unit_based", unit: "drinks", pointsPerUnit: 5, dailyFreeUnits: 1 },
        { isNegative: true },
      ),
      "−5 per drink after the first",
    ],
    [activity({ type: "variable", basePoints: 1 }), null],
    [activity({ basePoints: 0 }), null],
  ])("case %#", (input, expected) => expect(describeScoring(input)).toBe(expected));
});

describe("getCalculatorActivities", () => {
  it("stays below the first distance bonus", () => {
    const [swim] = getCalculatorActivities([
      activity(
        { ...run, pointsPerUnit: 33 },
        { bonusThresholds: [{ metric: "distance_miles", threshold: 2.4 }] },
      ),
    ]);
    expect(swim.max).toBeLessThan(2.4);
    expect(swim.start).toBeLessThanOrEqual(swim.max);
  });

  it("leaves out anything it can't preview exactly", () => {
    expect(
      getCalculatorActivities([
        activity({ type: "completion", fixedPoints: 50 }),
        activity(run, { isNegative: true }),
        activity({ ...run, unit: "horses" }),
        activity({ ...run, basePoints: 5 }),
      ]),
    ).toEqual([]);
  });
});

it("formats prices without needless cents", () => {
  expect(formatPrice(3000)).toBe("$30");
  expect(formatPrice(3050)).toBe("$30.50");
});
