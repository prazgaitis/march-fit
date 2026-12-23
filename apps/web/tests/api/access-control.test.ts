import { beforeEach, describe, expect, it } from "vitest";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import {
  createTestAchievement,
  createTestActivityType,
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser,
} from "../helpers/convex";

type Registered = {
  isPublic?: boolean;
  isMutation?: boolean;
  isAction?: boolean;
  _handler?: (...args: never[]) => unknown;
};

const files = import.meta.glob([
  "../../../../packages/backend/{actions,mutations}/*.ts",
  "../../../../packages/backend/migrations.ts",
]) as Record<string, () => Promise<Record<string, Registered>>>;

// Public without a sign-in check of their own, each for a reason.
const REVIEWED = new Set([
  "payments.verifyCheckoutSession", // The Stripe session decides the result.
  "activities.importHealthWorkout", // Checked by mobileContext.
  "strava.testStravaConnection", // Checked by queries/users.current.
  "strava.importStravaActivity", // Checked by queries/users.current.
]);

it("has no public mutation or action without a caller check", async () => {
  const open: string[] = [];
  let checked = 0;
  for (const [path, load] of Object.entries(files)) {
    const file = path.split("/").pop()!.replace(".ts", "");
    for (const [name, fn] of Object.entries(await load())) {
      if (!fn?.isPublic || !(fn.isMutation || fn.isAction)) continue;
      checked++;
      const source = String(fn._handler);
      if (
        !/getCurrentUser|requireCurrentUser|getUserIdentity|require\w*Admin|isUserChallengeAdmin/.test(source) &&
        !REVIEWED.has(`${file}.${name}`)
      ) {
        open.push(`${file}.${name}`);
      }
    }
  }
  expect(checked).toBeGreaterThan(50);
  expect(open).toEqual([]);
});

it("keeps maintenance scripts and account tools off the public API", async () => {
  for (const [file, name] of [
    ["actions/clear", "clear"],
    ["actions/seed", "seed"],
    ["mutations/users", "createUser"],
    ["mutations/users", "mergeDuplicateByEmail"],
  ]) {
    const mod = await files[`../../../../packages/backend/${file}.ts`]();
    expect(mod[name].isPublic, `${file}.${name}`).toBeFalsy();
  }
});

describe("access", () => {
  let t: ReturnType<typeof createTestContext>;
  let owner: Id<"users">;
  let member: Id<"users">;
  let challengeId: Id<"challenges">;
  const as = (name: string) =>
    t.withIdentity({ subject: name, email: `${name}@example.com` });

  beforeEach(async () => {
    t = createTestContext();
    const user = (name: string, role: "user" | "admin" = "user") =>
      createTestUser(t, { email: `${name}@example.com`, username: name, role });
    owner = await user("owner");
    member = await user("member");
    await user("site", "admin");
    challengeId = (await createTestChallenge(t, owner)) as Id<"challenges">;
    await createTestParticipation(t, member, challengeId);
  });

  it("only lets members change their own profile, and never the email", async () => {
    const update = api.mutations.users.updateUser;
    await expect(t.mutation(update, { userId: member, name: "Hacked" })).rejects.toThrow();
    await expect(as("owner").mutation(update, { userId: member, name: "Hacked" })).rejects.toThrow();
    await expect(
      as("member").mutation(update, { userId: member, email: "owner@example.com" } as never),
    ).rejects.toThrow();
    await as("member").mutation(update, { userId: member, name: "Me" });
    const saved = await t.run((ctx) => ctx.db.get(member));
    expect(saved).toMatchObject({ name: "Me", email: "member@example.com" });
  });

  it("only lets challenge admins change scoring", async () => {
    const activityTypeId = (await createTestActivityType(t, challengeId)) as Id<"activityTypes">;
    const achievementId = await createTestAchievement(t, challengeId, {
      criteriaType: "streak",
      requiredDays: 3,
    });
    const edits = [
      (c: ReturnType<typeof as>) =>
        c.mutation(api.mutations.activityTypes.updateActivityType, { activityTypeId, name: "New" }),
      (c: ReturnType<typeof as>) =>
        c.mutation(api.mutations.achievements.updateAchievement, { achievementId, bonusPoints: 5 }),
      (c: ReturnType<typeof as>) =>
        c.mutation(api.mutations.badges.createBadge, { challengeId, name: "Badge" }),
      (c: ReturnType<typeof as>) =>
        c.mutation(api.mutations.categoryLeaderAwards.revokeWeeklyAwards, { challengeId, weekNumber: 1 }),
    ];
    for (const edit of edits) {
      await expect(edit(t as never)).rejects.toThrow();
      await expect(edit(as("member"))).rejects.toThrow("Not authorized");
      await edit(as("owner"));
    }
  });

  it("only lets site admins change the shared categories", async () => {
    const create = api.mutations.categories.createCategory;
    await expect(as("owner").mutation(create, { name: "Mine" })).rejects.toThrow("Not authorized");
    await as("site").mutation(create, { name: "Shared" });
  });

  it("never sends connection tokens, and only shows connections to those allowed", async () => {
    await t.run((ctx) =>
      ctx.db.insert("userIntegrations", {
        userId: member, service: "strava", accessToken: "secret-a", refreshToken: "secret-r",
        expiresAt: 1, athleteId: 7, revoked: false, createdAt: 1, updatedAt: 1,
      }),
    );
    const mine = api.queries.integrations.getByUser;
    const all = api.queries.integrations.getChallengeParticipantsWithStrava;
    expect(await t.query(mine, { userId: member })).toEqual([]);
    expect(await as("owner").query(mine, { userId: member })).toEqual([]);
    expect(await t.query(all, { challengeId })).toEqual([]);
    expect(await as("member").query(all, { challengeId })).toEqual([]);
    const own = await as("member").query(mine, { userId: member });
    const people = await as("owner").query(all, { challengeId });
    expect(own).toHaveLength(1);
    expect(people).toHaveLength(1);
    expect(JSON.stringify([own, people])).not.toContain("secret");
    const preview = api.actions.strava.fetchActivitiesWithScoringPreview;
    await expect(as("member").action(preview, { userId: member, challengeId })).rejects.toThrow("Not authorized");
    // Not in the challenge, so its admin can't reach their account.
    await expect(as("owner").action(preview, { userId: owner, challengeId })).rejects.toThrow("Not authorized");
  });

  it("keeps notifications private", async () => {
    await t.run((ctx) =>
      ctx.db.insert("notifications", { userId: member, actorId: owner, type: "like", createdAt: 1 }),
    );
    expect(await as("owner").query(api.queries.notifications.getByUser, { userId: member })).toEqual([]);
    expect(await t.query(api.queries.notifications.getUnreadCount, { userId: member })).toBe(0);
    expect(await as("member").query(api.queries.notifications.getUnreadCount, { userId: member })).toBe(1);
    await expect(
      as("owner").mutation(api.mutations.notifications.markAllAsRead, { userId: member }),
    ).rejects.toThrow("Not authorized");
  });

  it("doesn't let the owner of a new challenge read another challenge's emails", async () => {
    const attacker = await createTestUser(t, { email: "new@example.com", username: "new" });
    const own = (await createTestChallenge(t, attacker)) as Id<"challenges">;
    const emailSequenceId = await t.run((ctx) =>
      ctx.db.insert("emailSequences", {
        challengeId: own, name: "n", subject: "s", body: "b", trigger: "manual",
        enabled: true, createdAt: 1, updatedAt: 1,
      }),
    );
    const args = { emailSequenceId, sourceChallengeId: challengeId };
    const people = api.queries.emailSequences.getOtherChallengeParticipants;
    expect(await as("new").query(people, args)).toEqual([]);
    expect(await as("site").query(people, args)).toHaveLength(1);
    const choices = api.queries.emailSequences.listChallengesForImport;
    expect(await as("new").query(choices, { excludeChallengeId: own })).toEqual([]);
    expect(await as("site").query(choices, { excludeChallengeId: own })).toHaveLength(1);
  });

  it("only shows flagged workouts and exports to challenge admins", async () => {
    const flagged = api.queries.admin.listFlaggedActivities;
    const activityTypeId = (await createTestActivityType(t, challengeId)) as Id<"activityTypes">;
    const activityId = await t.run((ctx) =>
      ctx.db.insert("activities", {
        userId: member, challengeId, activityTypeId, loggedDate: 1, metrics: {}, source: "manual",
        pointsEarned: 1, flagged: true, adminCommentVisibility: "internal",
        resolutionStatus: "pending", createdAt: 1, updatedAt: 1,
      }),
    );
    const detail = api.queries.admin.getFlaggedActivityDetail;
    expect(await as("member").query(flagged, { challengeId })).toEqual({ items: [], total: 0 });
    expect(await as("member").query(detail, { activityId })).toBeNull();
    expect((await as("owner").query(flagged, { challengeId })).total).toBe(1);
    expect((await as("owner").query(detail, { activityId }))?.activity.id).toBe(activityId);

    await t.run((ctx) =>
      ctx.db.insert("exports", {
        challengeId, requestedById: owner, status: "pending", createdAt: 1, updatedAt: 1,
      }),
    );
    const exportsList = api.queries.exports.listByChallenge;
    expect(await as("member").query(exportsList, { challengeId })).toEqual([]);
    expect(await as("owner").query(exportsList, { challengeId })).toHaveLength(1);
  });
});
