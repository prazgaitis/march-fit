import { expect, test } from "vitest";
import {
  activityStats,
  activityTitle,
  activityWhen,
  pointsBreakdown,
} from "@/lib/activity-summary";
import { decodePolyline } from "@/lib/polyline";

const run = {
  name: "Run",
  scoringConfig: { unit: "miles", pointsPerUnit: 7.5 },
};
const metrics = {
  miles: 5.01,
  distance_miles: 5.01,
  kilometers: 8.06,
  distance_km: 8.06,
  minutes: 52,
  moving_minutes: 50,
  average_pace_min_per_km: "6:15",
  average_heartrate: 148.2,
  elevation_gain_m: 26,
};
const values = (stats: { label: string; value: string }[]) =>
  stats.map((stat) => `${stat.label}: ${stat.value}`);

test("a run shows distance and time first, then the rest", () => {
  expect(values(activityStats({ metrics }, run))).toEqual([
    "Distance: 5.01 mi",
    "Time: 50 min",
    "Pace: 10:04 /mi",
    "Avg heart rate: 148 bpm",
    "Elevation: 85 ft",
  ]);
});

test("a challenge scored in kilometres stays metric", () => {
  expect(
    values(
      activityStats(
        { metrics },
        { name: "Run", scoringConfig: { unit: "kilometers" } },
      ),
    ),
  ).toEqual([
    "Distance: 8.06 km",
    "Time: 50 min",
    "Pace: 6:15 /km",
    "Avg heart rate: 148 bpm",
    "Elevation: 26 m",
  ]);
});

test("time shows the minutes that were scored", () => {
  const type = { name: "Cardio", scoringConfig: { unit: "minutes" } };
  expect(
    values(
      activityStats({ metrics: { minutes: 75, moving_minutes: 60 } }, type),
    ),
  ).toEqual(["Time: 1h 15m"]);
});

test("other units are named, and stay in the first two", () => {
  const type = { name: "Circuits", scoringConfig: { unit: "circuits" } };
  const stats = activityStats(
    { metrics: { circuits: 3, miles: 1, minutes: 20 } },
    type,
  );
  expect(values(stats.slice(0, 2))).toEqual(["Circuits: 3", "Distance: 1 mi"]);
  expect(
    activityStats(
      { metrics: { completion: 1 } },
      { scoringConfig: { unit: "completion" } },
    ),
  ).toEqual([]);
  expect(activityStats({}, null)).toEqual([]);
});

test("only an imported name becomes the title", () => {
  expect(
    activityTitle({ source: "strava", notes: "Morning Run" }, run),
  ).toEqual({
    title: "Morning Run",
    subtitle: "Run",
    notesAreTitle: true,
  });
  expect(
    activityTitle({ source: "manual", notes: "Felt great" }, run),
  ).toMatchObject({
    title: "Run",
    notesAreTitle: false,
  });
  // Edited afterwards in the note editor.
  const edited = JSON.stringify({ type: "doc", content: [] });
  expect(activityTitle({ source: "strava", notes: edited }, run).title).toBe(
    "Run",
  );
});

test("points explain themselves only when there is something to explain", () => {
  expect(pointsBreakdown({ metrics, pointsEarned: 37.575 }, run)).toEqual([
    { label: "5.01 mi × 7.5", points: 37.575 },
  ]);
  const bonus = { description: "5 mile bonus", bonusPoints: 5 };
  expect(
    pointsBreakdown(
      { metrics: {}, pointsEarned: 15, triggeredBonuses: [bonus] },
      run,
    ),
  ).toEqual([
    { label: "Workout", points: 10 },
    { label: "5 mile bonus", points: 5 },
  ]);
  expect(pointsBreakdown({ metrics: {}, pointsEarned: 10 }, run)).toEqual([]);
});

test("dates read from the workout's own calendar day", () => {
  const loggedDate = Date.UTC(2027, 2, 11);
  expect(
    activityWhen(
      { loggedDate, localTime: "09:12", source: "strava" },
      "2027-03-11",
    ),
  ).toBe("Today at 9:12 AM · Strava");
  expect(activityWhen({ loggedDate, localTime: "00:05" }, "2027-03-12")).toBe(
    "Yesterday at 12:05 AM",
  );
  expect(activityWhen({ loggedDate, source: "manual" }, "2027-03-20")).toBe(
    "Mar 11, 2027",
  );
});

test("decodes the documented polyline example", () => {
  expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
    [38.5, -120.2],
    [40.7, -120.95],
    [43.252, -126.453],
  ]);
  expect(decodePolyline("")).toEqual([]);
});
