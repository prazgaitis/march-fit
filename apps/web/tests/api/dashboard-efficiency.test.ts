import { beforeEach, describe, expect, it } from "vitest";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import { memberStats } from "@/lib/challenge-stats";
import {
  createTestActivityType,
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser, asSiteAdmin
} from "../helpers/convex";
import { insertTestActivity } from "../helpers/activities";

const HOUR = 60 * 60 * 1000;

describe("dashboard queries", () => {
  let t: ReturnType<typeof createTestContext>;
  let viewer: Id<"users">;
  let other: Id<"users">;
  let outsider: Id<"users">;
  let challengeId: Id<"challenges">;
  let typeId: Id<"activityTypes">;

  const user = (name: string) =>
    createTestUser(t, { email: `${name}@example.com`, username: name }) as Promise<Id<"users">>;

  const log = (
    userId: Id<"users">,
    createdAt: number,
    fields: Record<string, unknown> = {},
  ) =>
    t.run((ctx) =>
      insertTestActivity(ctx, {
        userId,
        challengeId,
        activityTypeId: typeId,
        loggedDate: createdAt,
        metrics: {},
        source: "manual",
        pointsEarned: 1,
        flagged: false,
        adminCommentVisibility: "internal",
        resolutionStatus: "pending",
        createdAt,
        updatedAt: createdAt,
        ...fields,
      } as Parameters<typeof insertTestActivity>[1]),
    );

  const setPoints = (userId: Id<"users">, totalPoints: number) =>
    t.run(async (ctx) => {
      const row = await ctx.db
        .query("userChallenges")
        .withIndex("userChallengeUnique", (q) =>
          q.eq("userId", userId).eq("challengeId", challengeId),
        )
        .first();
      await ctx.db.patch(row!._id, { totalPoints, currentStreak: 3 });
    });

  beforeEach(async () => {
    t = createTestContext();
    viewer = await user("viewer");
    other = await user("other");
    outsider = await user("outsider");
    challengeId = (await createTestChallenge(t, viewer)) as Id<"challenges">;
    typeId = (await createTestActivityType(t, challengeId)) as Id<"activityTypes">;
    await createTestParticipation(t, viewer, challengeId);
    await createTestParticipation(t, other, challengeId);
  });

  it("derives the same member stats as the per-viewer query", async () => {
    await setPoints(viewer, 20);
    await setPoints(other, 50);
    await log(other, Date.now());

    for (const userId of [viewer, other, outsider]) {
      const [summary, participation, legacy] = await Promise.all([
        (await asSiteAdmin(t)).query(api.queries.challenges.getDashboardSummary, { challengeId }),
        (await asSiteAdmin(t)).query(api.queries.participations.getByUserAndChallenge, { userId, challengeId }),
        (await asSiteAdmin(t)).query(api.queries.challenges.getDashboardData, { userId, challengeId }),
      ]);
      expect(legacy!.stats).toMatchObject(memberStats(summary.pointTotals, participation));
      expect(summary.latestActivityId).toBe(legacy!.latestActivityId);
    }
  });

  it("leaves out people who left when ranking and counting members", async () => {
    await setPoints(viewer, 20);
    await setPoints(other, 50);
    await createTestParticipation(t, outsider, challengeId, { totalPoints: 90, leftAt: 1 });
    const as = await asSiteAdmin(t);

    const [summary, participation, overview, count, mine, theirs] = await Promise.all([
      as.query(api.queries.challenges.getDashboardSummary, { challengeId }),
      as.query(api.queries.participations.getByUserAndChallenge, { userId: viewer, challengeId }),
      as.query(api.queries.challenges.getDashboardData, { userId: viewer, challengeId }),
      as.query(api.queries.participations.getCount, { challengeId }),
      as.query(api.queries.users.getProfile, { userId: viewer, challengeId }),
      as.query(api.queries.users.getProfile, { userId: outsider, challengeId }),
    ]);

    const expected = { userRank: 2, totalParticipants: 2, totalPoints: 70 };
    expect(memberStats(summary.pointTotals, participation)).toMatchObject(expected);
    expect(overview!.stats).toMatchObject(expected);
    expect(overview!.leaderboard.map((row) => row.participantId)).toEqual([other, viewer]);
    expect(count).toBe(2);
    expect(mine!.participation).toMatchObject({ rank: 2, totalParticipants: 2 });
    expect(theirs!.participation!.rank).toBeNull();
  });

  it("shares a rank between tied members", () => {
    const tied = { totalPoints: 20, currentStreak: 0 };
    expect(memberStats([50, 20, 20], tied).userRank).toBe(2);
  });

  it("only suggests challenge participants, to participants", async () => {
    await t.run(async (ctx) => {
      for (const [author, score] of [[outsider, 90], [other, 10]] as const) {
        await ctx.db.insert("userAffinities", {
          challengeId, viewerUserId: viewer, authorUserId: author, score, updatedAt: 1,
        });
      }
      await ctx.db.insert("userAffinities", {
        challengeId, viewerUserId: outsider, authorUserId: other, score: 10, updatedAt: 1,
      });
    });
    const suggestionsFor = async (name: string) =>
      (await t.withIdentity({ email: `${name}@example.com` })
        .query(api.queries.follows.getSuggestions, { challengeId })).map((s) => s.id);

    expect(await suggestionsFor("viewer")).toEqual([other]);
    expect(await suggestionsFor("outsider")).toEqual([]);
  });

  it("counts and clears only unread notifications", async () => {
    await t.run(async (ctx) => {
      for (const readAt of [undefined, undefined, 5]) {
        await ctx.db.insert("notifications", {
          userId: viewer, actorId: other, type: "like", createdAt: 1, readAt,
        });
      }
      await ctx.db.insert("notifications", {
        userId: other, actorId: viewer, type: "like", createdAt: 1,
      });
    });
    const as = (name: string) => t.withIdentity({ email: `${name}@example.com` });
    const unread = (userId: Id<"users">, name = "viewer") =>
      as(name).query(api.queries.notifications.getUnreadCount, { userId });

    expect(await unread(viewer)).toBe(2);
    expect(await as("viewer").mutation(api.mutations.notifications.markAllAsRead, { userId: viewer }))
      .toEqual({ marked: 2 });
    expect(await unread(viewer)).toBe(0);
    expect(await unread(other, "other")).toBe(1);
  });

  it("loads only recent activities with media for stories", async () => {
    const now = Date.now();
    const media = { optimizedMediaIds: ["cf:photo"] };
    await log(other, now - 72 * HOUR, media);
    await log(other, now - HOUR);
    const story = await log(other, now - HOUR, media);

    const query = (storyMaxAgeMs?: number) =>
      t.withIdentity({ email: "viewer@example.com" })
        .query(api.queries.algorithmicFeed.getAlgorithmicFeed, { challengeId, storyMaxAgeMs });
    expect((await query()).page).toHaveLength(3);
    expect((await query(48 * HOUR)).page.map((item) => item.activity._id)).toEqual([story]);
  });

  it("returns a member's newest media from this challenge, up to the limit", async () => {
    const now = Date.now();
    const media = { optimizedMediaIds: ["cf:photo"] };
    const elsewhere = (await createTestChallenge(t, viewer)) as Id<"challenges">;
    await log(other, now - 3, media);
    const second = await log(other, now - 2, media);
    const newest = await log(other, now - 1, media);
    await log(other, now);
    await log(other, now, { ...media, challengeId: elsewhere });

    const stories = await (await asSiteAdmin(t)).query(api.queries.activities.getUserStories, {
      userId: other, challengeId, limit: 2,
    });
    expect(stories.map((s) => s.activityId)).toEqual([newest, second]);
  });
});
