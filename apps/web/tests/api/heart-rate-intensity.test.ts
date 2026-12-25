import { describe, expect, it, vi } from "vitest";
import { api, internal } from "@repo/backend";
import { ageDecade, suggestedMaxHeartRate } from "@repo/backend/lib/heartRate";
import { chooseWorkoutType } from "@repo/backend/lib/importedWorkout";
import {
  createTestActivityType,
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser,
} from "../helpers/convex";

const types = [
  { _id: "hi", name: "Hi-Intensity Cardio" },
  { _id: "lo", name: "Lo-Intensity Cardio" },
  { _id: "run", name: "Outdoor Run" },
];
const pick = (sport: string, average?: number, max?: number, mappings: { externalType: string; activityTypeId: string }[] = [], from = types) =>
  chooseWorkoutType(from, mappings, { type: sport, sport_type: sport, average_heartrate: average }, max)?.type._id;

describe("Hi-Intensity rule", () => {
  it("needs a whole-workout average above 75% of max heart rate", () => {
    for (const sport of ["Workout", "Crossfit", "Elliptical", "HighIntensityIntervalTraining", "StairStepper"]) {
      expect(pick(sport)).toBe("lo");
      expect(pick(sport, 170)).toBe("lo");
      expect(pick(sport, undefined, 180)).toBe("lo");
      expect(pick(sport, 135, 180)).toBe("lo"); // exactly 75%
      expect(pick(sport, 136, 180)).toBe("hi");
    }
  });

  it("never upgrades lifting, core or Pilates, and leaves other categories alone", () => {
    for (const sport of ["WeightTraining", "CoreTraining", "Pilates"]) expect(pick(sport, 170, 180)).toBe("lo");
    expect(pick("Run", 170, 180)).toBe("run");
  });

  it("applies to a challenge's own mappings too", () => {
    expect(pick("Workout", 150, 180, [{ externalType: "Workout", activityTypeId: "lo" }])).toBe("hi");
    expect(pick("Tennis", 100, 180, [{ externalType: "Tennis", activityTypeId: "hi" }])).toBe("lo");
    expect(pick("Workout", 150, 180, [{ externalType: "Workout", activityTypeId: "run" }])).toBe("run");
  });

  it("leaves challenges without both intensity types alone", () => {
    expect(pick("Workout", 170, 180, [], [types[1]])).toBe("lo");
    expect(pick("Workout", 170, 180, [], [types[0]])).toBe("hi");
    expect(pick("Workout", undefined, undefined, [], [types[0]])).toBe("hi");
    expect(pick("Workout", 170, 180, [], [{ _id: "st", name: "Strength Training" }])).toBe("st");
  });

  it("puts HIIT in a type named HIIT when the challenge has one", () => {
    const hiit = { _id: "hiit", name: "HIIT Class" };
    const sport = "HighIntensityIntervalTraining";
    expect(pick(sport, 170, 180, [], [...types, hiit])).toBe("hiit");
    expect(pick(sport, undefined, undefined, [], [hiit])).toBe("hiit");
    expect(pick("Workout", undefined, undefined, [], [...types, hiit])).toBe("lo");
    expect(pick(sport, undefined, undefined, [{ externalType: sport, activityTypeId: "run" }], [...types, hiit])).toBe("run");
    // An intensity type that mentions HIIT still goes by heart rate.
    expect(pick(sport, undefined, undefined, [], [{ _id: "hi", name: "Hi-Intensity Cardio (HIIT)" }, types[1]])).toBe("lo");
  });

  it("suggests a range from the age decade", () => {
    expect(ageDecade(37)).toBe(30);
    expect(ageDecade(undefined)).toBeNull();
    expect(suggestedMaxHeartRate(30)).toEqual({ low: 181, high: 190 });
  });
});

it("keeps the setting to its owner and uses it for both providers", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2027-03-12T02:00:00Z"));
    const t = createTestContext();
    const email = "watch@example.com";
    const account = await createTestUser(t, { email, age: 37 });
    await createTestUser(t, { email: "other@example.com", username: "other" });
    const challengeId = await createTestChallenge(t, account, { startDate: "2027-03-01", endDate: "2027-03-31" });
    await createTestParticipation(t, account, challengeId);
    const scoringConfig = { type: "unit_based", unit: "minutes", pointsPerUnit: 1 };
    const lo = await createTestActivityType(t, challengeId, { name: "Lo-Intensity Cardio", scoringConfig });
    const hi = await createTestActivityType(t, challengeId, { name: "Hi-Intensity Cardio", scoringConfig });
    const me = t.withIdentity({ subject: "me", email });
    const other = t.withIdentity({ subject: "other", email: "other@example.com" });
    const save = api.mutations.users.updateHeartRate;
    const read = api.queries.users.heartRate;

    expect(await me.query(read, {})).toEqual({ ageDecade: 30, maxHeartRate: null });
    await expect(t.mutation(save, { ageDecade: 30, maxHeartRate: 180 })).rejects.toThrow();
    await expect(me.mutation(save, { ageDecade: 37, maxHeartRate: 180 })).rejects.toThrow();
    await expect(me.mutation(save, { ageDecade: 30, maxHeartRate: 20 })).rejects.toThrow();
    await me.mutation(save, { ageDecade: 30, maxHeartRate: 200 });
    await me.mutation(save, { ageDecade: 30, maxHeartRate: 180 });
    expect(await me.query(read, {})).toEqual({ ageDecade: 30, maxHeartRate: 180 });
    expect(await other.query(read, {})).toEqual({ ageDecade: null, maxHeartRate: null });
    expect(await t.query(read, {})).toBeNull();
    const stored = await t.run((ctx) => ctx.db.get(account));
    expect(stored?.age).toBe(30);
    expect(stored).not.toHaveProperty("maxHeartRate");

    const health = (uuid: string, localTime: string, averageHeartRate?: number) =>
      me.mutation(api.mutations.activities.importHealthWorkout, {
        account, challengeId, today: "2027-03-11", day: "2027-03-11", uuid, localTime,
        sport: "HighIntensityIntervalTraining", seconds: 1800, averageHeartRate,
      });
    const strava = (id: number, time: string, average_heartrate?: number) =>
      t.mutation(internal.mutations.stravaWebhook.createFromStrava, {
        userId: account, challengeId,
        stravaActivity: {
          id, type: "Workout", sport_type: "HighIntensityIntervalTraining", name: "HIIT",
          start_date_local: `2027-03-11T${time}:00`, start_date: "2027-03-11T14:30:00Z",
          elapsed_time: 1800, moving_time: 1800, photo_count: 0, average_heartrate,
        },
      });

    expect(await health("aaaaaaaa-bbbb-cccc-dddd-000000000001", "08:00", 150)).toBe("imported");
    // The same workout, measured just under the cutoff by the other provider.
    expect(await strava(1, "08:00", 134)).toBeNull();
    expect(await health("aaaaaaaa-bbbb-cccc-dddd-000000000002", "10:00")).toBe("imported");
    expect(await strava(2, "12:00", 150)).toBeTruthy();
    expect(await strava(3, "14:00", 120)).toBeTruthy();

    const rows = await t.run((ctx) => ctx.db.query("activities").collect());
    expect(rows.map((row) => row.activityTypeId)).toEqual([hi, lo, hi, lo]);
    expect(rows[0].metrics).not.toHaveProperty("average_heartrate");

    await me.mutation(save, { ageDecade: null, maxHeartRate: null });
    expect(await me.query(read, {})).toEqual({ ageDecade: null, maxHeartRate: null });
  } finally {
    vi.useRealTimers();
  }
});
