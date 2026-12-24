import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, components, internal } from "@repo/backend/_generated/api";
import type { Id } from "@repo/backend/_generated/dataModel";
import authSchema from "../../../../packages/backend/node_modules/@convex-dev/better-auth/dist/component/schema.js";
import {
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestPaymentRecord,
  createTestUser,
} from "../helpers/convex";

const authModules = import.meta.glob([
  "../../../../packages/backend/node_modules/@convex-dev/better-auth/dist/component/**/*.js",
  "!**/adapterTest.js",
]);

describe("deleting an account", () => {
  let t: ReturnType<typeof createTestContext>;
  let alex: Id<"users">;
  let sam: Id<"users">;
  let challengeId: Id<"challenges">;
  let requests: string[];
  const as = (name: string) =>
    t.withIdentity({ subject: `auth-${name}`, email: `${name}@example.com` });
  const settle = () => t.finishAllScheduledFunctions(vi.runAllTimers);

  beforeEach(async () => {
    vi.useFakeTimers();
    requests = [];
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      requests.push(`${init?.method ?? "GET"} ${url}`);
      return Response.json({ success: true, result: {} });
    });
    process.env.CLOUDFLARE_ACCOUNT_ID = "acct";
    process.env.CLOUDFLARE_API_TOKEN = "token";
    t = createTestContext();
    t.registerComponent("betterAuth", authSchema, authModules);
    const user = (name: string, overrides = {}) =>
      createTestUser(t, { email: `${name}@example.com`, username: name, name, ...overrides });
    alex = await user("alex", {
      avatarUrl: "https://imagedelivery.net/hash/face-1/thumbnail",
      location: "Chicago",
      age: 30,
    });
    sam = await user("sam");
    challengeId = (await createTestChallenge(t, alex)) as Id<"challenges">;
    await createTestParticipation(t, alex, challengeId, { totalPoints: 90, role: "admin" });
    await createTestParticipation(t, sam, challengeId, { totalPoints: 40 });
    await createTestPaymentRecord(t, alex, challengeId, { stripeCustomerEmail: "alex@example.com" });

    await t.run(async (ctx) => {
      const now = Date.now();
      const activityTypeId = await ctx.db.insert("activityTypes", {
        challengeId,
        name: "Run",
        scoringConfig: { unit: "minutes", pointsPerUnit: 1 },
        contributesToStreak: true,
        isNegative: false,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("userIntegrations", {
        userId: alex,
        service: "strava",
        athleteId: 5,
        accessToken: "access",
        refreshToken: "refresh",
        expiresAt: now / 1000 + 9999,
        revoked: false,
        createdAt: now,
        updatedAt: now,
      });
      const post = {
        challengeId,
        isPinned: false,
        createdAt: now,
        updatedAt: now,
      };
      const thread = await ctx.db.insert("forumPosts", { ...post, userId: alex, title: "Plans", content: "Run?" });
      await ctx.db.insert("forumPosts", { ...post, userId: sam, content: "Yes", parentPostId: thread });
      await ctx.db.insert("forumPosts", { ...post, userId: alex, title: "Alone", content: "Hello" });
      // More than one batch of workouts, plus one of Sam's that Alex commented on.
      const activity = (userId: Id<"users">, day: number, media?: string) =>
        ctx.db.insert("activities", {
          userId,
          challengeId,
          activityTypeId,
          loggedDate: Date.UTC(2024, 0, day),
          pointsEarned: 5,
          metrics: {},
          source: "manual",
          flagged: false,
          adminCommentVisibility: "internal",
          resolutionStatus: "pending",
          optimizedMediaIds: media ? [media] : undefined,
          createdAt: now,
          updatedAt: now,
        });
      for (let day = 1; day <= 12; day++) await activity(alex, day, day === 1 ? "cfi:run-1" : undefined);
      const samsRun = await activity(sam, 3);
      const comment = { createdAt: now, updatedAt: now };
      await ctx.db.insert("comments", { ...comment, userId: alex, activityId: samsRun, content: "Nice" });
      await ctx.db.insert("comments", { ...comment, userId: sam, activityId: samsRun, content: "Thanks" });
      await ctx.db.insert("likes", { userId: alex, activityId: samsRun, createdAt: now });
    });
    const authUser = await t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: "user",
        data: {
          name: "alex",
          email: "alex@example.com",
          emailVerified: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
    await t.mutation(components.betterAuth.adapter.create, {
      input: {
        model: "session",
        data: {
          userId: authUser._id,
          token: "tok",
          expiresAt: Date.now() + 1e9,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const remaining = () =>
    t.run(async (ctx) => ({
      activities: await ctx.db.query("activities").collect(),
      comments: await ctx.db.query("comments").collect(),
      likes: await ctx.db.query("likes").collect(),
      posts: await ctx.db.query("forumPosts").collect(),
      members: await ctx.db.query("userChallenges").collect(),
      integrations: await ctx.db.query("userIntegrations").collect(),
      payments: await ctx.db.query("paymentRecords").collect(),
      user: await ctx.db.get(alex),
      challenge: await ctx.db.get(challengeId),
    }));

  it("removes the person at once and everything they posted soon after", async () => {
    await as("alex").mutation(api.mutations.accountDeletion.deleteMyAccount, { confirm: "delete" });

    const now = await remaining();
    expect(now.members.map((m) => m.userId)).toEqual([sam]);
    expect(now.challenge?.creatorId).toBe(sam);
    expect(now.integrations).toEqual([]);
    expect(now.user).toMatchObject({ name: "Deleted member", role: "user" });
    expect(JSON.stringify({ ...now.user, deletedAuthId: "" })).not.toMatch(/alex|Chicago|face-1/);
    for (const model of ["user", "session"] as const) {
      expect(await t.query(components.betterAuth.adapter.findOne, { model })).toBeNull();
    }

    await settle();
    const later = await remaining();
    expect(later.activities.map((a) => a.userId)).toEqual([sam]);
    expect(later.comments.map((c) => c.content)).toEqual(["Thanks"]);
    expect(later.likes).toEqual([]);
    // Sam's reply keeps its thread, without Alex's words.
    expect(later.posts.map((p) => p.content).sort()).toEqual(["This post was deleted.", "Yes"]);
    expect(later.payments).toHaveLength(1);
    expect(later.payments[0].stripeCustomerEmail).toBeUndefined();
    const deleted = requests.filter((r) => r.startsWith("DELETE"));
    expect(deleted.some((r) => r.endsWith("/face-1"))).toBe(true);
    expect(deleted.some((r) => r.endsWith("/run-1"))).toBe(true);
    expect(requests).toContain("POST https://www.strava.com/oauth/deauthorize");
  });

  it("doesn't come back through an old session, but can sign up afresh", async () => {
    await as("alex").mutation(api.mutations.accountDeletion.deleteMyAccount, { confirm: "delete" });
    expect(await as("alex").mutation(api.mutations.users.ensureCurrent, {})).toBeNull();
    const fresh = t.withIdentity({ subject: "auth-new", email: "alex@example.com", name: "Alex" });
    const created = await fresh.mutation(api.mutations.users.ensureCurrent, {});
    expect(created?._id).toBeTruthy();
    expect(created?._id).not.toBe(alex);
    await settle();
  });

  it("only deletes the caller, and never cleans up an account in use", async () => {
    await expect(
      t.mutation(api.mutations.accountDeletion.deleteMyAccount, { confirm: "delete" }),
    ).rejects.toThrow();
    await expect(
      t.mutation(internal.mutations.accountDeletion.removeContent, { userId: sam, challengeIds: [] }),
    ).rejects.toThrow();
    expect((await remaining()).members).toHaveLength(2);
  });

  it("lets support delete an account when both details match", async () => {
    const remove = (email: string) =>
      t.mutation(internal.mutations.accountDeletion.deleteForMember, { userId: alex, email });
    await expect(remove("sam@example.com")).rejects.toThrow();
    expect(await remove("alex@example.com")).toEqual({ deleted: true });
    await settle();
    expect((await remaining()).activities.map((a) => a.userId)).toEqual([sam]);
  });
});
