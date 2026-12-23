import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getCurrentUser, requireCurrentUser } from "./ids";

/** Global admins, the challenge creator and members with the admin role. */
export async function isCurrentUserChallengeAdmin(
  ctx: QueryCtx | MutationCtx,
  challengeId: Id<"challenges">,
): Promise<boolean> {
  const user = await getCurrentUser(ctx);
  if (!user) return false;
  const challenge = await ctx.db.get(challengeId);
  if (!challenge) return false;
  if (user.role === "admin" || challenge.creatorId === user._id) return true;

  const participation = await ctx.db
    .query("userChallenges")
    .withIndex("userChallengeUnique", (q) =>
      q.eq("userId", user._id).eq("challengeId", challengeId),
    )
    .first();
  return participation?.role === "admin" && !participation.leftAt;
}

/** For things shared by every challenge. Anyone can create a challenge, so its admins aren't enough. */
export async function requireGlobalAdmin(ctx: QueryCtx | MutationCtx) {
  const user = await requireCurrentUser(ctx);
  if (user.role !== "admin") throw new Error("Not authorized - site admin required");
}

export async function requireChallengeAdmin(
  ctx: QueryCtx | MutationCtx,
  challengeId: Id<"challenges">,
) {
  await requireCurrentUser(ctx);
  if (!(await isCurrentUserChallengeAdmin(ctx, challengeId))) {
    throw new Error("Not authorized - challenge admin required");
  }
}
