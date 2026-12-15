import { expect, it, vi } from "vitest";
import { api } from "@repo/backend";
import {
  createTestActivityType,
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser,
} from "../helpers/convex";

it("imports once on the workout's local day and stops when Strava connects", async () => {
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
  } finally {
    vi.useRealTimers();
  }
});
