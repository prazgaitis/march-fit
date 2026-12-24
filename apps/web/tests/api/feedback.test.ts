import { expect, it } from "vitest";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import {
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser,
} from "../helpers/convex";

it("tells every other challenge admin once about new feedback and answers", async () => {
  const t = createTestContext();
  const user = (name: string) =>
    createTestUser(t, { email: `${name}@example.com`, username: name });
  const [owner, admin, member, other] = await Promise.all(
    ["owner", "admin", "member", "other"].map(user),
  );
  const challengeId = await createTestChallenge(t, owner);
  await createTestParticipation(t, owner, challengeId, { role: "admin" });
  await createTestParticipation(t, admin, challengeId, { role: "admin" });
  await createTestParticipation(t, member, challengeId);
  await createTestParticipation(t, other, challengeId);
  const as = (email: string) =>
    t.withIdentity({ subject: email, email: `${email}@example.com` });
  const sent = async (type: string) =>
    t.run(async (ctx) =>
      (await ctx.db.query("notifications").collect())
        .filter((n) => n.type === type)
        .map((n) => n.userId as Id<"users">)
        .sort(),
    );

  const feedbackId = await as("member").mutation(
    api.mutations.feedback.create,
    { challengeId, type: "bug", description: "It froze" },
  );
  expect(await sent("feedback_new")).toEqual([owner, admin].sort());

  await as("member").mutation(api.mutations.comments.createOnFeedback, {
    feedbackId,
    content: "Still happening",
  });
  expect(await sent("feedback_reply")).toEqual([owner, admin].sort());

  // Admins aren't told about their own feedback.
  await as("admin").mutation(api.mutations.feedback.create, {
    challengeId,
    type: "idea",
    description: "More themes",
  });
  expect(await sent("feedback_new")).toEqual([owner, owner, admin].sort());
});
