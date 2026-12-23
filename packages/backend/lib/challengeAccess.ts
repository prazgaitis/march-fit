import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getCurrentUser } from "./ids";

/** Members, the creator and site admins. The same people who can open the dashboard. */
export async function canUserViewChallenge(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users"> | null,
  challengeId: Id<"challenges">,
): Promise<boolean> {
  if (!user) return false;
  if (user.role === "admin") return true;
  const participation = await ctx.db
    .query("userChallenges")
    .withIndex("userChallengeUnique", (q) =>
      q.eq("userId", user._id).eq("challengeId", challengeId),
    )
    .first();
  if (participation && !participation.leftAt) return true;
  return (await ctx.db.get(challengeId))?.creatorId === user._id;
}

export async function canViewChallenge(
  ctx: QueryCtx | MutationCtx,
  challengeId: Id<"challenges">,
): Promise<boolean> {
  return canUserViewChallenge(ctx, await getCurrentUser(ctx), challengeId);
}

export async function canViewActivity(
  ctx: QueryCtx | MutationCtx,
  activityId: Id<"activities">,
): Promise<boolean> {
  const activity = await ctx.db.get(activityId);
  return !!activity && canViewChallenge(ctx, activity.challengeId);
}

/** What a page of results looks like to someone who can't see any. */
export const emptyPage = () => ({ page: [], isDone: true, continueCursor: "" });
