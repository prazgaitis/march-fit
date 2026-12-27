import { beforeEach, describe, expect, it } from "vitest";
import { api, internal } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import { generateApiKey } from "../../../../packages/backend/lib/apiKey";
import { insertTestActivity } from "../helpers/activities";
import {
  createTestAchievement,
  createTestActivityType,
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestPaymentConfig,
  createTestUser,
} from "../helpers/convex";

type T = ReturnType<typeof createTestContext>;

async function setup() {
  const t = createTestContext();
  const user = (name: string, role: "user" | "admin" = "user") =>
    createTestUser(t, { email: `${name}@example.com`, username: name, role });
  const ids = {
    creator: await user("creator"),
    active: await user("active"),
    inactive: await user("inactive"),
    site: await user("site", "admin"),
    member: await user("member"),
  };
  const challengeId = await createTestChallenge(t, ids.creator);
  await createTestParticipation(t, ids.active, challengeId, { role: "admin" });
  await createTestParticipation(t, ids.inactive, challengeId, {
    role: "admin",
    leftAt: Date.now(),
  });
  await createTestParticipation(t, ids.member, challengeId);
  await createTestPaymentConfig(t, challengeId);
  const activityTypeId = await createTestActivityType(t, challengeId);
  const activityId = await t.run((ctx) =>
    insertTestActivity(ctx as never, {
      userId: ids.member,
      challengeId,
      activityTypeId,
      loggedDate: Date.UTC(2024, 0, 5),
      pointsEarned: 10,
      source: "manual",
      flagged: false,
      adminCommentVisibility: "internal",
      resolutionStatus: "pending",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );
  const now = Date.now();
  const { feedbackId, postId } = await t.run(async (ctx) => ({
    feedbackId: await ctx.db.insert("feedback", {
      challengeId,
      userId: ids.member,
      type: "bug",
      description: "Something broke",
      status: "open",
      createdAt: now,
      updatedAt: now,
    }),
    postId: await ctx.db.insert("forumPosts", {
      challengeId,
      userId: ids.member,
      title: "Hello",
      content: "Hi",
      isPinned: false,
      createdAt: now,
      updatedAt: now,
    }),
  }));
  return { t, ids, challengeId, activityTypeId, activityId, feedbackId, postId };
}

type World = Awaited<ReturnType<typeof setup>>;
type Name = "creator" | "active" | "inactive" | "site" | "member";
const as = (t: T, name: Name) =>
  t.withIdentity({ subject: name, email: `${name}@example.com` });
const page = { numItems: 10, cursor: null };

/** Each throws for people who don't run the challenge. */
const guarded: Record<string, (w: World, name: Name) => Promise<unknown>> = {
  "participations.updateRole": ({ t, challengeId, ids }, n) =>
    as(t, n).mutation(api.mutations.participations.updateRole, {
      challengeId,
      userId: ids.member,
      role: "member",
    }),
  "challenges.updateChallenge": ({ t, challengeId }, n) =>
    as(t, n).mutation(api.mutations.challenges.updateChallenge, { challengeId, name: "New" }),
  "admin.adminLogActivityForUser": ({ t, challengeId, activityTypeId, ids }, n) =>
    as(t, n).mutation(api.mutations.admin.adminLogActivityForUser, {
      challengeId,
      activityTypeId,
      userId: ids.member,
      loggedDate: "2024-01-06",
    }),
  "admin.adminDeleteActivity": ({ t, activityId }, n) =>
    as(t, n).mutation(api.mutations.admin.adminDeleteActivity, { activityId }),
  "exports.requestExport": ({ t, challengeId }, n) =>
    as(t, n).mutation(api.mutations.exports.requestExport, { challengeId }),
  "payments.clearTestPayment": ({ t, challengeId, ids }, n) =>
    as(t, n).mutation(api.mutations.payments.clearTestPayment, {
      challengeId,
      userId: ids.member,
    }),
  "emailSequences.create": ({ t, challengeId }, n) =>
    as(t, n).mutation(api.mutations.emailSequences.create, {
      challengeId,
      name: "Welcome",
      subject: "Hi",
      body: "Hi",
      trigger: "manual",
    }),
  "miniGames.create": ({ t, challengeId }, n) =>
    as(t, n).mutation(api.mutations.miniGames.create, {
      challengeId,
      type: "pr_week",
      name: "PR Week",
      startsAt: Date.UTC(2024, 0, 8),
      endsAt: Date.UTC(2024, 0, 14),
    }),
  "comments.createOnFeedback": ({ t, feedbackId }, n) =>
    as(t, n).mutation(api.mutations.comments.createOnFeedback, { feedbackId, content: "Hi" }),
  "feedback.markFixed": ({ t, feedbackId }, n) =>
    as(t, n).mutation(api.mutations.feedback.markFixed, { feedbackId }),
  "forumPosts.update": ({ t, postId }, n) =>
    as(t, n).mutation(api.mutations.forumPosts.update, { postId, content: "Edited" }),
  "forumPosts.remove": ({ t, postId }, n) =>
    as(t, n).mutation(api.mutations.forumPosts.remove, { postId }),
  "forumPosts.togglePin": ({ t, postId }, n) =>
    as(t, n).mutation(api.mutations.forumPosts.togglePin, { postId }),
  "integrationMappings.upsert": ({ t, challengeId, activityTypeId }, n) =>
    as(t, n).mutation(api.mutations.integrationMappings.upsert, {
      challengeId,
      activityTypeId,
      service: "strava",
      externalType: "Run",
    }),
  "feedback.listForAdmin": ({ t, challengeId }, n) =>
    as(t, n).query(api.queries.feedback.listForAdmin, { challengeId }),
  "forumPosts.listForAdmin": ({ t, challengeId }, n) =>
    as(t, n).query(api.queries.forumPosts.listForAdmin, { challengeId, paginationOpts: page }),
  // Called by the HTTP API with the key owner's ID.
  "apiMutations.updateParticipantRoleForUser": ({ t, challengeId, ids }, n) =>
    t.mutation(internal.mutations.apiMutations.updateParticipantRoleForUser, {
      userId: ids[n],
      challengeId,
      targetUserId: ids.member,
      role: "member",
    }),
  "apiMutations.createFeedbackCommentForUser": ({ t, feedbackId, ids }, n) =>
    t.mutation(internal.mutations.apiMutations.createFeedbackCommentForUser, {
      userId: ids[n],
      feedbackId,
      content: "Hi",
    }),
  "apiMutations.updateForumPostForUser": ({ t, postId, ids }, n) =>
    t.mutation(internal.mutations.apiMutations.updateForumPostForUser, {
      userId: ids[n],
      postId,
      content: "Edited",
    }),
  "apiMutations.removeForumPostForUser": ({ t, postId, ids }, n) =>
    t.mutation(internal.mutations.apiMutations.removeForumPostForUser, { userId: ids[n], postId }),
  "apiMutations.toggleForumPinForUser": ({ t, postId, ids }, n) =>
    t.mutation(internal.mutations.apiMutations.toggleForumPinForUser, { userId: ids[n], postId }),
};

/** Each answers whether the person runs the challenge, in its own shape. */
const reported: Record<string, (w: World, name: Name) => Promise<boolean>> = {
  "participations.isUserChallengeAdmin": async ({ t, challengeId }, n) =>
    (await as(t, n).query(api.queries.participations.isUserChallengeAdmin, { challengeId }))
      .isAdmin,
  "paymentConfigInternal.checkChallengeAdmin": async ({ t, challengeId }, n) =>
    (
      await t.query(internal.queries.paymentConfigInternal.checkChallengeAdmin, {
        email: `${n}@example.com`,
        challengeId,
      })
    ).isAdmin,
  "feedback.listByChallenge": async ({ t, challengeId }, n) =>
    (await as(t, n).query(api.queries.feedback.listByChallenge, { challengeId })).canMarkFixed,
  "forumPosts.getByIdInternal": async ({ t, postId, ids }, n) =>
    (await t.query(internal.queries.forumPosts.getByIdInternal, { postId, userId: ids[n] }))!
      .isAdmin,
  "wrapped.getWrappedPreview": async ({ t, challengeId, ids }, n) =>
    (await as(t, n).query(api.queries.wrapped.getWrappedPreview, {
      challengeId,
      userId: ids.member,
    })) !== null,
  "admin.getFlaggedActivityDetail": async ({ t, activityId }, n) =>
    (await as(t, n).query(api.queries.admin.getFlaggedActivityDetail, { activityId })) !== null,
  "comments.getByFlaggedActivity": async ({ t, activityId, ids }, n) => {
    await t.run((ctx) =>
      ctx.db.insert("comments", {
        parentType: "flagged_activity",
        activityId,
        userId: ids.creator,
        content: "Note",
        visibility: "internal",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    );
    return (
      (await as(t, n).query(api.queries.comments.getByFlaggedActivity, { activityId })).length > 0
    );
  },
};

describe("challenge admin checks", () => {
  let w: World;
  beforeEach(async () => {
    w = await setup();
  });

  describe.each(Object.entries(guarded))("%s", (_, call) => {
    it.each(["creator", "active", "site"] as const)("allows %s", async (name) => {
      await expect(call(w, name)).resolves.not.toThrow();
    });
    it("refuses a non-active member", async () => {
      await expect(call(w, "inactive")).rejects.toThrow(/Not authorized|Only admins/);
    });
  });

  describe.each(Object.entries(reported))("%s", (_, call) => {
    it.each(["creator", "active", "site"] as const)("is true for %s", async (name) => {
      expect(await call(w, name)).toBe(true);
    });
    it.each(["inactive", "member"] as const)("is false for %s", async (name) => {
      expect(await call(w, name)).toBe(false);
    });
  });

  it("gives the reason someone is an admin", async () => {
    const reason = async (name: Name) =>
      (
        await as(w.t, name).query(api.queries.participations.isUserChallengeAdmin, {
          challengeId: w.challengeId,
        })
      ).reason;
    expect(await reason("site")).toBe("global_admin");
    expect(await reason("creator")).toBe("creator");
    expect(await reason("active")).toBe("challenge_admin");
    expect(await reason("inactive")).toBeNull();
  });

  it("answers the HTTP API the same way", async () => {
    const status = async (name: Name) => {
      const { rawKey, keyHash, keyPrefix } = await generateApiKey();
      await w.t.run((ctx) =>
        ctx.db.insert("apiKeys", {
          userId: w.ids[name],
          keyHash,
          keyPrefix,
          name,
          createdAt: Date.now(),
        }),
      );
      const response = await w.t.fetch(`/api/v1/challenges/${w.challengeId}/flagged`, {
        headers: { Authorization: `Bearer ${rawKey}` },
      });
      return response.status;
    };
    expect(await status("active")).toBe(200);
    expect(await status("inactive")).toBe(403);
  });

  describe.each([
    ["resolveFlagForUser", { status: "resolved" }],
    ["addAdminCommentForUser", { comment: "Hi", visibility: "internal" }],
    ["adminEditActivityForUser", { notes: "Edited" }],
  ] as const)("the HTTP API's %s", (name, extra) => {
    const run = (who: Name) =>
      w.t.mutation(internal.mutations.apiMutations[name] as any, {
        userId: w.ids[who],
        activityId: w.activityId,
        ...extra,
      });
    it.each(["creator", "active", "site"] as const)("allows %s", async (who) => {
      await expect(run(who)).resolves.toMatchObject({ success: true });
    });
    it.each(["inactive", "member"] as const)("refuses %s", async (who) => {
      await expect(run(who)).rejects.toThrow("challenge admin required");
    });
  });

  describe("HTTP API requests", () => {
    const patch = async (name: Name, path: string, body: unknown) => {
      const { rawKey, keyHash, keyPrefix } = await generateApiKey();
      await w.t.run((ctx) =>
        ctx.db.insert("apiKeys", { userId: w.ids[name], keyHash, keyPrefix, name, createdAt: Date.now() }),
      );
      return (
        await w.t.fetch(`/api/v1/${path}`, {
          method: "PATCH",
          headers: { Authorization: `Bearer ${rawKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      ).status;
    };

    it("uses the caller from the API key", async () => {
      const path = `admin/activities/${w.activityId}`;
      expect(await patch("member", path, { notes: "x", userId: w.ids.creator })).toBe(400);
      expect((await w.t.run((ctx) => ctx.db.get(w.activityId)))!.notes).toBeUndefined();
      expect(await patch("active", path, { notes: "x" })).toBe(200);
    });

    it("changes only the item in the address", async () => {
      const otherId = await createTestChallenge(w.t, w.ids.member, { name: "Mine" });
      const otherType = await createTestActivityType(w.t, otherId, { name: "Mine" });
      const achievement = (challengeId: Id<"challenges">) =>
        createTestAchievement(w.t, challengeId, { criteriaType: "streak", requiredDays: 3 });
      const [mine, theirs] = [await achievement(otherId), await achievement(w.challengeId)];

      await patch("member", `challenges/${otherId}`, { name: "New", challengeId: w.challengeId });
      await patch("member", `activity-types/${otherType}`, { name: "New", activityTypeId: w.activityTypeId });
      await patch("member", `achievements/${mine}`, { name: "New", achievementId: theirs });

      const names = await w.t.run(async (ctx) => [
        (await ctx.db.get(w.challengeId))!.name,
        (await ctx.db.get(w.activityTypeId))!.name,
        (await ctx.db.get(theirs))!.name,
      ]);
      expect(names).toEqual(["Test Challenge", "Test Activity", "Test Achievement"]);
    });
  });

  describe("notification recipients", () => {
    const recipients = (type: string) =>
      w.t.run(async (ctx) =>
        (await ctx.db.query("notifications").collect())
          .filter((n) => n.type === type)
          .map((n) => n.userId)
          .sort(),
      );
    const expected = () => [w.ids.creator, w.ids.active].sort() as Id<"users">[];

    it("tells the creator and active admins about feedback", async () => {
      await as(w.t, "member").mutation(api.mutations.feedback.create, {
        challengeId: w.challengeId,
        type: "idea",
        description: "An idea",
      });
      expect(await recipients("feedback_new")).toEqual(expected());
    });

    it("tells the creator and active admins about a new member", async () => {
      await createTestUser(w.t, { email: "joiner@example.com", username: "joiner" });
      await w.t
        .withIdentity({ subject: "joiner", email: "joiner@example.com" })
        .mutation(api.mutations.participations.join, { challengeId: w.challengeId });
      expect(await recipients("join")).toEqual(expected());
    });
  });
});
