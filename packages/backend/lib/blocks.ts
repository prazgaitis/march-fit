import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isChallengeAdmin } from "./challengeAdmin";

type Ctx = Pick<QueryCtx | MutationCtx, "db">;

/** True when either person has blocked the other. */
export async function isBlockedBetween(
  ctx: Ctx,
  a: Id<"users">,
  b: Id<"users">,
): Promise<boolean> {
  if (a === b) return false;
  const [mine, theirs] = await Promise.all([findBlock(ctx, a, b), findBlock(ctx, b, a)]);
  return !!mine || !!theirs;
}

export function findBlock(ctx: Ctx, blockerId: Id<"users">, blockedId: Id<"users">) {
  return ctx.db
    .query("blocks")
    .withIndex("blockerBlocked", (q) =>
      q.eq("blockerId", blockerId).eq("blockedId", blockedId),
    )
    .first();
}

/**
 * People whose posts this viewer shouldn't see: anyone they blocked and anyone
 * who blocked them. Someone running the challenge keeps seeing members who
 * blocked them, or blocking an admin would hide posts from review.
 */
export async function hiddenUserIds(
  ctx: Ctx,
  viewer: Doc<"users"> | null,
  challengeId?: Id<"challenges">,
): Promise<Set<Id<"users">>> {
  if (!viewer) return new Set();
  const [mine, theirs] = await Promise.all([
    ctx.db
      .query("blocks")
      .withIndex("blockerBlocked", (q) => q.eq("blockerId", viewer._id))
      .collect(),
    ctx.db
      .query("blocks")
      .withIndex("blockedId", (q) => q.eq("blockedId", viewer._id))
      .collect(),
  ]);
  const hidden = new Set(mine.map((row) => row.blockedId));
  if (theirs.length && !(challengeId && (await isChallengeAdmin(ctx, viewer, challengeId)))) {
    for (const row of theirs) hidden.add(row.blockerId);
  }
  return hidden;
}
