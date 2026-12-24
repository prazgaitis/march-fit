import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { insertNotification } from "./notifications";

/** Tells the challenge's admins that a member sent feedback or answered a reply. */
export async function notifyFeedbackAdmins(
  ctx: MutationCtx,
  feedbackId: Id<"feedback">,
  type: "feedback_new" | "feedback_reply",
) {
  const feedback = (await ctx.db.get(feedbackId)) as Doc<"feedback"> | null;
  if (!feedback) return;
  const challenge = await ctx.db.get(feedback.challengeId);
  const members = await ctx.db
    .query("userChallenges")
    .withIndex("challengeId", (q) => q.eq("challengeId", feedback.challengeId))
    .collect();
  const admins = new Set(
    members.filter((m) => m.role === "admin").map((m) => m.userId),
  );
  if (challenge) admins.add(challenge.creatorId);
  admins.delete(feedback.userId);

  for (const userId of admins) {
    await insertNotification(ctx, {
      userId,
      actorId: feedback.userId,
      type,
      data: {
        feedbackId,
        challengeId: feedback.challengeId,
        title: feedback.title ?? feedback.description.slice(0, 60),
      },
      createdAt: Date.now(),
    });
  }
}
