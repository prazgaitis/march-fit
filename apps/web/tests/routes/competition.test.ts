import { beforeEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/v1/competition/route";
import { getCurrentUser } from "@/lib/auth";
import { fetchAuthQuery } from "@/lib/server-auth";

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ _id: "viewer" })),
}));
vi.mock("@/lib/server-auth", () => ({
  fetchAuthQuery: vi.fn(),
}));

const query = vi.mocked(fetchAuthQuery);

const send = (
  action: string,
  args: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) =>
  POST(
    new Request("https://www.march.fit/api/v1/competition", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://www.march.fit",
        ...headers,
      },
      body: JSON.stringify({
        action,
        today: "2027-03-12",
        challengeId: "live",
        ...args,
      }),
    }),
  );

beforeEach(() => {
  query.mockReset().mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [{ id: "past", start: "2026-03-01", end: "2026-03-31" }],
  });
});

test("requires authentication", async () => {
  vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
  expect((await send("cumulative")).status).toBe(401);
  expect(query).not.toHaveBeenCalled();
});

test("rejects non-json, cross-origin, and unknown challenges", async () => {
  const badType = await POST(
    new Request("https://www.march.fit/api/v1/competition", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "{}",
    }),
  );
  expect(badType.status).toBe(415);

  const badOrigin = await send("cumulative", {}, { Origin: "https://evil.test" });
  expect(badOrigin.status).toBe(403);

  const outsider = await send("cumulative", { challengeId: "secret" });
  expect(outsider.status).toBe(403);
});

test("returns cumulative category leaderboard for active and archived challenges", async () => {
  query.mockResolvedValueOnce({
    categories: [
      {
        category: { id: "run", name: "Running", unit: "miles" },
        women: [
          {
            rank: 1,
            user: {
              id: "u1",
              name: "Ada",
              username: "ada",
              avatarUrl: null,
              gender: "female",
            },
            totalPoints: 40,
            totalMetricValue: 12.5,
          },
        ],
        men: [],
        noGender: [],
      },
    ],
  });

  const res = await send("cumulative", { challengeId: "past" });
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({
    isArchived: true,
    categories: [
      {
        category: { id: "run", name: "Running", unit: "miles" },
        women: [{ rank: 1, totalMetricValue: 12.5 }],
      },
    ],
  });
});

test("defaults weekly leaderboard to local week for active challenge and week 1 for archived", async () => {
  // 2027-03-12 is day 11 (0-indexed) from 2027-03-01 => week 2
  query.mockResolvedValueOnce({
    weekNumber: 2,
    totalWeeks: 5,
    currentWeek: 1,
    categories: [
      {
        category: { id: "run", name: "Running", unit: "miles" },
        entries: [],
      },
    ],
  });

  const activeRes = await send("weekly", { today: "2027-03-12" });
  expect(activeRes.status).toBe(200);
  expect(query.mock.calls[1][1]).toEqual({
    challengeId: "live",
    weekNumber: 2,
  });
  expect(await activeRes.json()).toMatchObject({
    weekNumber: 2,
    totalWeeks: 5,
    currentWeek: 2,
    isArchived: false,
  });

  // Archived challenge defaults to week 1 and currentWeek 0
  query
    .mockResolvedValueOnce({
      account: "viewer",
      challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
      history: [{ id: "past", start: "2026-03-01", end: "2026-03-31" }],
    })
    .mockResolvedValueOnce({
      weekNumber: 1,
      totalWeeks: 5,
      currentWeek: 53,
      categories: [],
    });

  const archivedRes = await send("weekly", { challengeId: "past" });
  expect(archivedRes.status).toBe(200);
  expect(query.mock.calls[3][1]).toEqual({
    challengeId: "past",
    weekNumber: 1,
  });
  expect(await archivedRes.json()).toMatchObject({
    weekNumber: 1,
    currentWeek: 0,
    isArchived: true,
  });
});

test("forwards explicit weekNumber on weekly leaderboard", async () => {
  query.mockResolvedValueOnce({
    weekNumber: 4,
    totalWeeks: 5,
    currentWeek: 2,
    categories: [],
  });

  const res = await send("weekly", { weekNumber: 4 });
  expect(res.status).toBe(200);
  expect(query.mock.calls[1][1]).toEqual({
    challengeId: "live",
    weekNumber: 4,
  });
});

test("returns user points ledger with running totals and plain-text notes", async () => {
  query.mockResolvedValueOnce({
    user: { id: "viewer", name: "Pat", username: "pat" },
    challenge: { id: "live", name: "March 2027" },
    totalPoints: 35,
    totalActivityPoints: 32,
    totalActivityBasePoints: 27,
    totalActivityBonusPoints: 5,
    totalStreakBonus: 3,
    streakMinPoints: 10,
    days: [
      {
        date: "2027-03-02",
        streakBonus: 2,
        activityBasePoints: 15,
        activityBonusPoints: 5,
        activityPoints: 20,
        dayTotal: 22,
        activities: [
          {
            id: "a2",
            activityTypeName: "Running",
            isNegative: false,
            pointsEarned: 20,
            basePoints: 15,
            bonusPoints: 5,
            triggeredBonuses: [{ description: "10K bonus", bonusPoints: 5 }],
            notes: JSON.stringify({
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Felt strong!" }],
                },
              ],
            }),
          },
        ],
      },
      {
        date: "2027-03-01",
        streakBonus: 1,
        activityBasePoints: 12,
        activityBonusPoints: 0,
        activityPoints: 12,
        dayTotal: 13,
        activities: [
          {
            id: "a1",
            activityTypeName: "Cycling",
            isNegative: false,
            pointsEarned: 12,
            basePoints: 12,
            bonusPoints: 0,
            notes: "Easy spin",
          },
        ],
      },
    ],
  });

  const res = await send("ledger");
  expect(res.status).toBe(200);
  expect(query.mock.calls[1][1]).toEqual({
    userId: "viewer",
    challengeId: "live",
  });
  const body = await res.json();
  expect(body.totalPoints).toBe(35);
  expect(body.days[0].runningTotal).toBe(35);
  expect(body.days[0].activities[0].notes).toBe("Felt strong!");
  expect(body.days[1].runningTotal).toBe(13);
});

test("returns 404 when ledger target is not participating in challenge", async () => {
  query.mockResolvedValueOnce(null);
  const res = await send("ledger", { userId: "outsider" });
  expect(res.status).toBe(404);
});

test("returns activity catalog, local-date availability, scoring rules, and achievements", async () => {
  query
    .mockResolvedValueOnce({
      activityTypes: [
        {
          _id: "at1",
          name: "Running",
          description: "Track your miles.<br/>[Watch](https://youtu.be/dQw4w9WgXcQ)",
          categoryId: "cat2",
          contributesToStreak: true,
          isNegative: false,
          displayOrder: 1,
          bonusThresholds: [
            {
              metric: "miles",
              threshold: 10,
              bonusPoints: 5,
              description: "10+ miles",
            },
          ],
          scoringConfig: {
            unit: "miles",
            pointsPerUnit: 8,
            maxUnits: 26,
          },
          availableThisWeek: true,
          challengeUsed: 3,
          weekUsed: 1,
          isSpecial: false,
          effectiveMaxPerChallenge: undefined,
          isMaxedOut: false,
        },
        {
          _id: "at2",
          name: "Drinks",
          description: "Overindulgence penalty",
          categoryId: "cat1",
          contributesToStreak: false,
          isNegative: true,
          scoringConfig: {
            unit: "drinks",
            pointsPerUnit: 2,
            freebiesPerDay: 2,
          },
          availableThisWeek: true,
          challengeUsed: 0,
          weekUsed: 0,
          isSpecial: false,
          effectiveMaxPerChallenge: undefined,
          isMaxedOut: false,
        },
      ],
      categories: {
        cat2: { _id: "cat2", name: "Cardio", sortOrder: 1 },
        cat1: { _id: "cat1", name: "Penalties", sortOrder: 2 },
      },
      currentWeek: 2,
      totalWeeks: 5,
      specialsUsedThisWeek: 1,
      specialsPerWeekLimit: 3,
      todayStreakPoints: 6,
      streakMinPoints: 10,
    })
    .mockResolvedValueOnce([
      {
        achievementId: "ach1",
        name: "First 5K",
        description: "Run 3.1 miles",
        bonusPoints: 10,
        criteriaType: "count",
        currentCount: 1,
        requiredCount: 1,
        isEarned: true,
      },
    ]);

  const res = await send("catalog", { today: "2027-03-12" });
  expect(res.status).toBe(200);
  expect(query.mock.calls[1][1]).toEqual({
    challengeId: "live",
    todayDateMs: Date.UTC(2027, 2, 12),
  });
  const body = await res.json();
  expect(body.categories.map((c: { name: string }) => c.name)).toEqual([
    "Cardio",
    "Penalties",
  ]);
  expect(body.activityTypes[0]).toMatchObject({
    id: "at1",
    name: "Running",
    description: "Track your miles.\nWatch",
    scoring: {
      unit: "miles",
      pointsPerUnit: 8,
      maxUnits: 26,
    },
  });
  expect(body.activityTypes[1].scoring.dailyFreeUnits).toBe(2);
  expect(body.achievements).toHaveLength(1);
});
