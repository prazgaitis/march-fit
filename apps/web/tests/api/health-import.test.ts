import { expect, it, vi } from "vitest";
import { api, internal } from "@repo/backend";
import {
  createTestActivityType,
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser,
} from "../helpers/convex";

it("imports once on the workout's local day and requires opt-in for simultaneous Strava sync", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2027-03-12T02:00:00Z"));
    const t = createTestContext();
    const email = "watch@example.com";
    const account = await createTestUser(t, { email });
    const challengeId = await createTestChallenge(t, account, {
      startDate: "2027-03-01",
      endDate: "2027-03-31",
    });
    await createTestParticipation(t, account, challengeId);
    await createTestActivityType(t, challengeId, {
      name: "Running",
      scoringConfig: {
        type: "unit_based",
        unit: "minutes",
        pointsPerUnit: 1,
        basePoints: 0,
      },
    });
    const client = t.withIdentity({ subject: "runner", email });
    const args = {
      account,
      challengeId,
      today: "2027-03-11",
      day: "2027-03-11",
      uuid: "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE",
      sport: "Run",
      localTime: "08:30",
      seconds: 1800,
      meters: 5000,
    };
    const run = api.mutations.activities.importHealthWorkout;
    const current = api.queries.activities.currentMobileChallenge;
    expect(await client.query(current, { today: args.today })).toMatchObject({
      account,
      challenge: { id: challengeId },
      strava: false,
    });
    const other = await createTestUser(t, {
      email: "other@example.com",
      username: "other",
    });
    await expect(
      client.mutation(run, { ...args, account: other }),
    ).rejects.toThrow();
    await expect(
      client.mutation(run, { ...args, day: "2027-03-12" }),
    ).rejects.toThrow();
    await expect(t.mutation(run, args)).rejects.toThrow();
    expect(await client.mutation(run, args)).toBe("imported");
    expect(await client.mutation(run, args)).toBe("duplicate");
    const rows = await t.run((ctx) => ctx.db.query("activities").collect());
    expect(rows).toMatchObject([
      {
        source: "apple_health",
        loggedDate: Date.UTC(2027, 2, 11),
        pointsEarned: 30,
        metrics: { kilometers: 5 },
      },
    ]);
    await expect(
      client.mutation(run, { ...args, day: "2027-02-28" }),
    ).rejects.toThrow();
    const strava = (id: number, time: string) =>
      t.mutation(internal.mutations.stravaWebhook.createFromStrava, {
        userId: account,
        challengeId,
        stravaActivity: {
          id,
          type: "Run",
          sport_type: "Run",
          name: "Run",
          start_date_local: "2027-03-11T" + time + ":00",
          start_date: "2027-03-11T14:30:00Z",
          elapsed_time: 1800,
          moving_time: 1800,
          distance: 5000,
          photo_count: 0,
        },
      });
    expect(await strava(10001, "08:30")).toBeNull();
    expect(await strava(10003, "08:32")).toBeNull();
    expect(await strava(10002, "12:30")).toBeTruthy();
    const otherWorkout = {
      ...args,
      localTime: "12:30",
      uuid: "00000000-aaaa-bbbb-cccc-111111111111",
    };
    expect(await client.mutation(run, otherWorkout)).toBe("duplicate");
    expect(
      (await t.run((ctx) => ctx.db.query("userChallenges").first()))
        ?.totalPoints,
    ).toBe(61); // two 30-point runs and one streak point
    vi.setSystemTime(new Date("2027-03-11T02:00:00Z"));
    await expect(
      client.mutation(run, {
        ...otherWorkout,
        today: "2027-03-12",
        day: "2027-03-12",
      }),
    ).rejects.toThrow("Invalid local day");
    vi.setSystemTime(new Date("2027-04-01T08:00:00Z"));
    expect(
      await client.mutation(run, {
        ...otherWorkout,
        today: "2027-04-01",
        day: "2027-03-31",
      }),
    ).toBe("imported");
    await expect(
      client.mutation(run, {
        ...otherWorkout,
        today: "2027-04-01",
        day: "2027-04-01",
      }),
    ).rejects.toThrow();
    vi.setSystemTime(new Date("2027-04-03T08:00:00Z"));
    await expect(
      client.mutation(run, { ...args, today: "2027-04-03", day: "2027-03-31" }),
    ).rejects.toThrow();
    vi.setSystemTime(new Date("2027-03-12T02:00:00Z"));
    await t.run((ctx) =>
      ctx.db.insert("userIntegrations", {
        userId: account,
        service: "strava",
        revoked: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    );
    await expect(client.mutation(run, args)).rejects.toThrow();
    const dual = { ...otherWorkout, uuid: "12345678-aaaa-bbbb-cccc-111111111111", dualImport: true, localTime: "12:29" };
    expect(await client.mutation(run, dual)).toBe("duplicate");
    expect(await client.mutation(run, { ...dual, seconds: 3600 })).toBe("imported");
    expect(await client.mutation(run, { ...dual, seconds: 3600 })).toBe("duplicate");
  } finally {
    vi.useRealTimers();
  }
});

it("keeps completed memberships separate from the import target in the off-season", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2027-06-12T12:00:00Z"));
    const t = createTestContext();
    const email = "archive@example.com";
    const account = await createTestUser(t, { email, username: "archive" });
    const past = await createTestChallenge(t, account, {
      startDate: "2027-03-01", endDate: "2027-03-31",
    });
    await createTestParticipation(t, account, past);
    const [later, soon, left] = await Promise.all(
      ["2028-03-01", "2027-06-13", "2027-06-14"].map((startDate) =>
        createTestChallenge(t, account, { startDate, endDate: "2028-03-31" }),
      ),
    );
    await createTestParticipation(t, account, later);
    await createTestParticipation(t, account, soon);
    await createTestParticipation(t, account, left, { leftAt: Date.now() });
    const client = t.withIdentity({ subject: "archive", email });
    expect(await client.query(api.queries.activities.currentMobileChallenge, { today: "2027-06-12" }))
      .toMatchObject({ identity: { username: "archive" }, challenge: null, recentChallenge: null, upcoming: [{ id: soon }, { id: later }], history: [{ id: past }] });
  } finally {
    vi.useRealTimers();
  }
});
