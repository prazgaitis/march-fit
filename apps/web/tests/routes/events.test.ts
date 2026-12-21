import { beforeEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/v1/events/route";
import { fetchAuthMutation, fetchAuthQuery } from "@/lib/server-auth";
import { getCurrentUser } from "@/lib/auth";

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ _id: "viewer" })),
}));
vi.mock("@/lib/server-auth", () => ({
  fetchAuthMutation: vi.fn(),
  fetchAuthQuery: vi.fn(),
}));

const query = vi.mocked(fetchAuthQuery);
const mutation = vi.mocked(fetchAuthMutation);

const send = (
  action: string,
  args: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) =>
  POST(
    new Request("https://www.march.fit/api/v1/events", {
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
  mutation.mockReset().mockResolvedValue({ success: true });
});

test("requires authentication", async () => {
  vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
  expect((await send("list")).status).toBe(401);
  expect(query).not.toHaveBeenCalled();
});

test("rejects non-member challenges", async () => {
  expect((await send("list", { challengeId: "stranger" })).status).toBe(403);
  expect(query).toHaveBeenCalledTimes(1);
});

test("validates content type, origin, and local date format", async () => {
  const wrongType = await POST(
    new Request("https://www.march.fit/api/v1/events", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "{}",
    }),
  );
  expect(wrongType.status).toBe(415);

  const crossOrigin = await send("list", {}, { Origin: "https://evil.example" });
  expect(crossOrigin.status).toBe(403);

  const badDate = await send("list", { today: "not-a-date" });
  expect(badDate.status).toBe(400);
});

test("lists active mini-games and undismissed announcement using local date", async () => {
  query
    // challenges.getById
    .mockResolvedValueOnce({
      announcement: "  **Bonus weekend** starts Friday!  ",
      announcementUpdatedAt: 2000,
    })
    // participations.getCurrentUserParticipation
    .mockResolvedValueOnce({
      dismissedAnnouncementAt: 1000,
    })
    // miniGames.getUserHistory
    .mockResolvedValueOnce([
      {
        miniGame: {
          id: "g_partner",
          type: "partner_week",
          name: "Partner Week",
          status: "active",
          startsAt: Date.UTC(2027, 2, 8),
          endsAt: Date.UTC(2027, 2, 15),
          config: { bonusPercentage: 15 },
        },
        participation: {
          id: "p1",
          initialState: { rank: 4 },
          partnerUser: {
            id: "u_partner",
            username: "alex",
            name: "Alex",
            avatarUrl: null,
          },
        },
      },
      {
        miniGame: {
          id: "g_hunt",
          type: "hunt_week",
          name: "Hunt Week",
          status: "active",
          startsAt: Date.UTC(2027, 2, 10),
          endsAt: Date.UTC(2027, 2, 17),
          config: { catchBonus: 75, caughtPenalty: 25 },
        },
        participation: {
          id: "p2",
          preyUser: {
            id: "u_prey",
            username: "sam",
            name: "Sam",
            avatarUrl: null,
          },
          hunterUser: {
            id: "u_hunter",
            username: "pat",
            name: "Pat",
            avatarUrl: null,
          },
        },
      },
      {
        miniGame: {
          id: "g_pr",
          type: "pr_week",
          name: "PR Week",
          status: "active",
          startsAt: Date.UTC(2027, 2, 12),
          endsAt: Date.UTC(2027, 2, 19),
          config: { prBonus: 100 },
        },
        participation: {
          id: "p3",
          initialState: { dailyPr: 80 },
        },
      },
    ])
    // miniGames.getUserStatus
    .mockResolvedValueOnce([
      {
        miniGame: {
          id: "g_partner",
          type: "partner_week",
          name: "Partner Week",
          startsAt: Date.UTC(2027, 2, 8),
          endsAt: Date.UTC(2027, 2, 15),
          config: { bonusPercentage: 15 },
        },
        participation: {
          id: "p1",
          initialState: { rank: 4 },
          partnerUser: {
            id: "u_partner",
            username: "alex",
            name: "Alex",
            avatarUrl: null,
          },
        },
        liveData: {
          userCurrentPoints: 300,
          partnerCurrentPoints: 250,
          partnerPeriodPoints: 120,
          preyCurrentPoints: null,
          hunterCurrentPoints: null,
          currentWeekMax: 0,
        },
      },
      {
        miniGame: {
          id: "g_hunt",
          type: "hunt_week",
          name: "Hunt Week",
          startsAt: Date.UTC(2027, 2, 10),
          endsAt: Date.UTC(2027, 2, 17),
          config: { catchBonus: 75, caughtPenalty: 25 },
        },
        participation: {
          id: "p2",
          preyUser: {
            id: "u_prey",
            username: "sam",
            name: "Sam",
            avatarUrl: null,
          },
          hunterUser: {
            id: "u_hunter",
            username: "pat",
            name: "Pat",
            avatarUrl: null,
          },
        },
        liveData: {
          userCurrentPoints: 300,
          partnerCurrentPoints: null,
          partnerPeriodPoints: 0,
          preyCurrentPoints: 280,
          hunterCurrentPoints: 260,
          currentWeekMax: 0,
        },
      },
      {
        miniGame: {
          id: "g_pr",
          type: "pr_week",
          name: "PR Week",
          startsAt: Date.UTC(2027, 2, 12),
          endsAt: Date.UTC(2027, 2, 19),
          config: { prBonus: 100 },
        },
        participation: {
          id: "p3",
          initialState: { dailyPr: 80 },
        },
        liveData: {
          userCurrentPoints: 300,
          partnerCurrentPoints: null,
          partnerPeriodPoints: 0,
          preyCurrentPoints: null,
          hunterCurrentPoints: null,
          currentWeekMax: 60,
        },
      },
    ]);

  const res = await send("list", { userId: "spoofed" });
  expect(res.status).toBe(200);
  const body = await res.json();

  expect(body.isArchived).toBe(false);
  expect(body.announcement).toEqual({
    text: "**Bonus weekend** starts Friday!",
    updatedAt: 2000,
    dismissible: true,
  });

  // Never uses spoofed userId — queries always receive authenticated account
  expect(query.mock.calls[3][1]).toEqual({
    challengeId: "live",
    userId: "viewer",
  });

  expect(body.games).toHaveLength(3);
  // Sorted most recent start first among active games: PR (03-12), Hunt (03-10), Partner (03-08)
  expect(body.games.map((g: { id: string }) => g.id)).toEqual([
    "g_pr",
    "g_hunt",
    "g_partner",
  ]);

  const pr = body.games[0];
  expect(pr).toMatchObject({
    start: "2027-03-12",
    end: "2027-03-19",
    daysLeft: 7,
    bonus: 0,
    bonusIsPreview: true,
    pr: {
      startingPr: 80,
      weekMax: 60,
      hitPr: false,
      progress: 75,
      pointsToGo: 21,
      prBonus: 100,
    },
  });

  const hunt = body.games[1];
  expect(hunt).toMatchObject({
    daysLeft: 5,
    bonus: 75,
    bonusIsPreview: true,
    hunt: {
      caughtPrey: true,
      wasCaught: false,
      preyGap: -20,
      hunterGap: 40,
    },
  });

  const partner = body.games[2];
  expect(partner).toMatchObject({
    daysLeft: 3,
    bonus: 18,
    bonusIsPreview: true,
    partner: {
      partnerRank: 4,
      partnerPoints: 120,
      bonusPercentage: 15,
      canPoke: true,
    },
  });
});

test("hides announcement when dismissed at or after update timestamp", async () => {
  query
    .mockResolvedValueOnce({
      announcement: "Old announcement",
      announcementUpdatedAt: 2000,
    })
    .mockResolvedValueOnce({ dismissedAnnouncementAt: 2000 })
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([]);

  const body = await (await send("list")).json();
  expect(body.announcement).toBeNull();
});

test("returns read-only archived challenge events without calling getUserStatus", async () => {
  query
    .mockResolvedValueOnce({
      announcement: "Final wrap-up!",
      announcementUpdatedAt: 1000,
    })
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce([
      {
        miniGame: {
          id: "g_done",
          type: "pr_week",
          name: "PR Week",
          status: "completed",
          startsAt: Date.UTC(2026, 2, 15),
          endsAt: Date.UTC(2026, 2, 22),
          config: { prBonus: 100 },
        },
        participation: {
          id: "p_done",
          initialState: { dailyPr: 50 },
          bonusPoints: 100,
          outcome: { hitPr: true, weekMaxPoints: 72 },
        },
      },
    ]);

  const res = await send("list", { challengeId: "past" });
  expect(res.status).toBe(200);
  // context + challenge + participation + history (no getUserStatus!)
  expect(query).toHaveBeenCalledTimes(4);

  const body = await res.json();
  expect(body.isArchived).toBe(true);
  expect(body.announcement).toEqual({
    text: "Final wrap-up!",
    updatedAt: 1000,
    dismissible: false,
  });
  expect(body.games[0]).toMatchObject({
    id: "g_done",
    status: "completed",
    daysLeft: null,
    bonus: 100,
    bonusIsPreview: false,
    pr: {
      startingPr: 50,
      weekMax: 72,
      hitPr: true,
      progress: 100,
      pointsToGo: 0,
    },
  });
});

test("disables canPoke when paired with self in Partner Week", async () => {
  query
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce([
      {
        miniGame: {
          id: "g_self",
          type: "partner_week",
          name: "Partner Week",
          status: "active",
          startsAt: Date.UTC(2027, 2, 8),
          endsAt: Date.UTC(2027, 2, 15),
        },
        participation: {
          id: "p_self",
          partnerUser: { id: "viewer", username: "me", name: "Me" },
        },
      },
    ])
    .mockResolvedValueOnce([
      {
        miniGame: {
          id: "g_self",
          type: "partner_week",
          name: "Partner Week",
          startsAt: Date.UTC(2027, 2, 8),
          endsAt: Date.UTC(2027, 2, 15),
        },
        participation: {
          id: "p_self",
          partnerUser: { id: "viewer", username: "me", name: "Me" },
        },
        liveData: {
          userCurrentPoints: 100,
          partnerCurrentPoints: 100,
          partnerPeriodPoints: 50,
          preyCurrentPoints: null,
          hunterCurrentPoints: null,
          currentWeekMax: 0,
        },
      },
    ]);

  const body = await (await send("list")).json();
  expect(body.games[0].partner.canPoke).toBe(false);
});

test("dismisses announcement on live challenge and blocks dismiss on archived", async () => {
  const ok = await send("dismissAnnouncement");
  expect(ok.status).toBe(200);
  expect(mutation).toHaveBeenCalledTimes(1);
  expect(mutation.mock.calls[0][1]).toEqual({ challengeId: "live" });

  query.mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [{ id: "past" }],
  });
  const blocked = await send("dismissAnnouncement", { challengeId: "past" });
  expect(blocked.status).toBe(403);
  expect(mutation).toHaveBeenCalledTimes(1);
});

test("pokes fellow member partner on live challenge and blocks archived, self, or outsider", async () => {
  query.mockResolvedValueOnce({ id: "u_partner", username: "alex" });
  const ok = await send("pokePartner", { userId: "u_partner" });
  expect(ok.status).toBe(200);
  expect(mutation).toHaveBeenCalledTimes(1);
  expect(mutation.mock.calls[0][1]).toEqual({
    userId: "u_partner",
    challengeId: "live",
  });

  // Self poke -> 403
  query.mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [{ id: "past" }],
  });
  expect((await send("pokePartner", { userId: "viewer" })).status).toBe(403);

  // Non-member -> 403
  query
    .mockResolvedValueOnce({
      account: "viewer",
      challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
      history: [{ id: "past" }],
    })
    .mockResolvedValueOnce(null);
  expect((await send("pokePartner", { userId: "outsider" })).status).toBe(403);

  // Archived -> 403
  query.mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [{ id: "past" }],
  });
  expect(
    (
      await send("pokePartner", {
        challengeId: "past",
        userId: "u_partner",
      })
    ).status,
  ).toBe(403);
  expect(mutation).toHaveBeenCalledTimes(1);
});
