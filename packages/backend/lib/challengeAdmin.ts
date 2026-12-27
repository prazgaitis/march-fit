import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getCurrentUser, requireCurrentUser } from "./ids";

/** For code that already has the participation row, such as notification recipients. */
export function hasActiveAdminRole(
  participation: Pick<Doc<"userChallenges">, "role" | "leftAt"> | null | undefined,
): boolean {
  return participation?.role === "admin" && !participation.leftAt;
}

/** The people to tell about a challenge: its creator and current members with the admin role. */
export async function challengeAdminIds(
  ctx: Pick<QueryCtx | MutationCtx, "db">,
  challengeId: Id<"challenges">,
): Promise<Set<Id<"users">>> {
  const challenge = await ctx.db.get(challengeId);
  const members = await ctx.db
    .query("userChallenges")
    .withIndex("challengeId", (q) => q.eq("challengeId", challengeId))
    .collect();
  const admins = new Set(members.filter(hasActiveAdminRole).map((m) => m.userId));
  if (challenge) admins.add(challenge.creatorId);
  return admins;
}

/** Global admins, the challenge creator and current members with the admin role. */
export async function isChallengeAdmin(
  ctx: Pick<QueryCtx | MutationCtx, "db">,
  user: Doc<"users">,
  challengeId: Id<"challenges">,
): Promise<boolean> {
  const challenge = await ctx.db.get(challengeId);
  if (!challenge) return false;
  if (user.role === "admin" || challenge.creatorId === user._id) return true;

  const participation = await ctx.db
    .query("userChallenges")
    .withIndex("userChallengeUnique", (q) =>
      q.eq("userId", user._id).eq("challengeId", challengeId),
    )
    .first();
  return hasActiveAdminRole(participation);
}

export async function isCurrentUserChallengeAdmin(
  ctx: QueryCtx | MutationCtx,
  challengeId: Id<"challenges">,
): Promise<boolean> {
  const user = await getCurrentUser(ctx);
  return !!user && (await isChallengeAdmin(ctx, user, challengeId));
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
  const user = await requireCurrentUser(ctx);
  const challenge = await ctx.db.get(challengeId);
  if (!challenge) throw new Error("Challenge not found");
  if (!(await isChallengeAdmin(ctx, user, challengeId))) {
    throw new Error("Not authorized - challenge admin required");
  }
  return { user, challenge };
}
