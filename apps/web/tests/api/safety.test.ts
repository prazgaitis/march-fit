import { beforeEach, describe, expect, it } from "vitest";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import {
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser,
} from "../helpers/convex";

describe("blocking and reporting", () => {
  let t: ReturnType<typeof createTestContext>;
  let alex: Id<"users">;
  let sam: Id<"users">;
  let owner: Id<"users">;
  let challengeId: Id<"challenges">;
  let activityId: Id<"activities">;
  const as = (name: string) =>
    t.withIdentity({ subject: name, email: `${name}@example.com` });
  const page = { numItems: 20, cursor: null };

  beforeEach(async () => {
    t = createTestContext();
    const user = (name: string) =>
      createTestUser(t, { email: `${name}@example.com`, username: name, name });
    owner = await user("owner");
    alex = await user("alex");
    sam = await user("sam");
    challengeId = (await createTestChallenge(t, owner)) as Id<"challenges">;
    for (const id of [owner, alex, sam]) await createTestParticipation(t, id, challengeId);
    activityId = await t.run(async (ctx) => {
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
      return ctx.db.insert("activities", {
        userId: owner,
        challengeId,
        activityTypeId,
        loggedDate: Date.parse("2024-01-05"),
        pointsEarned: 10,
        metrics: {},
        source: "manual",
        flagged: false,
        adminCommentVisibility: "internal",
        resolutionStatus: "pending",
        createdAt: now,
        updatedAt: now,
      });
    });
  });

  const comments = async (name: string) =>
    (
      await as(name).query(api.queries.comments.getByActivityId, {
        activityId,
        paginationOpts: page,
      })
    ).page.map((row: { author: { username: string } }) => row.author.username);

  it("hides comments both ways, but not from admins", async () => {
    await as("sam").mutation(api.mutations.comments.create, { activityId, content: "Hi from Sam" });
    await as("alex").mutation(api.mutations.comments.create, { activityId, content: "Hi from Alex" });
    await as("alex").mutation(api.mutations.blocks.block, { userId: sam });

    expect(await comments("alex")).toEqual(["alex"]);
    expect(await comments("sam")).toEqual(["sam"]);
    expect((await comments("owner")).sort()).toEqual(["alex", "sam"]);

    expect(await as("alex").query(api.queries.blocks.list, {})).toMatchObject([{ username: "sam" }]);
    // The other person isn't told.
    expect(await as("sam").query(api.queries.blocks.list, {})).toEqual([]);

    await as("alex").mutation(api.mutations.blocks.unblock, { userId: sam });
    expect((await comments("alex")).sort()).toEqual(["alex", "sam"]);
  });

  it("ends follows and stops pokes", async () => {
    await as("sam").mutation(api.mutations.follows.toggle, { userId: alex });
    await as("alex").mutation(api.mutations.blocks.block, { userId: sam });
    expect(await t.run((ctx) => ctx.db.query("follows").collect())).toEqual([]);
    await expect(
      as("sam").mutation(api.mutations.pokes.poke, { userId: alex, challengeId }),
    ).rejects.toThrow();
    await expect(
      as("sam").mutation(api.mutations.follows.toggle, { userId: alex }),
    ).rejects.toThrow();
  });

  it("marks a blocked member in their profile summary", async () => {
    await as("alex").mutation(api.mutations.blocks.block, { userId: sam });
    const summary = await as("alex").query(api.queries.participations.getMemberSummary, {
      challengeId,
      userId: sam,
    });
    expect(summary).toMatchObject({ username: "sam", blocked: true });
  });

  it("can't block yourself or act signed out", async () => {
    await expect(as("alex").mutation(api.mutations.blocks.block, { userId: alex })).rejects.toThrow();
    await expect(t.mutation(api.mutations.blocks.block, { userId: alex })).rejects.toThrow();
  });

  it("sends a reported comment to the admins, and not to its author", async () => {
    await as("sam").mutation(api.mutations.comments.create, { activityId, content: "Something rude" });
    const commentId = (await t.run((ctx) => ctx.db.query("comments").first()))!._id;
    await as("alex").mutation(api.mutations.reports.create, {
      challengeId,
      target: "comment",
      targetId: commentId,
      reason: "Rude",
    });

    const { items } = await as("owner").query(api.queries.feedback.listForAdmin, { challengeId });
    expect(items).toMatchObject([
      { type: "report", title: "Comment reported: @sam", description: "Rude\n\nThey wrote:\nSomething rude" },
    ]);
    const mine = await as("sam").query(api.queries.feedback.listByChallenge, { challengeId });
    expect(mine.items).toEqual([]);
    const told = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(told.filter((n) => n.type === "feedback_new").map((n) => n.userId)).toEqual([owner]);

    // The people running the challenge can take it down.
    await expect(
      as("alex").mutation(api.mutations.comments.remove, { commentId }),
    ).rejects.toThrow();
    await as("owner").mutation(api.mutations.comments.remove, { commentId });
    expect(await comments("alex")).toEqual([]);
  });

  it("only takes reports about things in the challenge, from its members", async () => {
    const other = (await createTestChallenge(t, owner)) as Id<"challenges">;
    const report = (name: string, args: object = {}) =>
      as(name).mutation(api.mutations.reports.create, {
        challengeId,
        target: "person" as const,
        targetId: sam as string,
        reason: "Rude",
        ...args,
      });
    expect(await report("alex")).toEqual({ reported: true });
    await expect(report("sam")).rejects.toThrow();
    await expect(report("alex", { reason: "  " })).rejects.toThrow();
    await expect(report("owner", { challengeId: other })).rejects.toThrow();
  });
});
