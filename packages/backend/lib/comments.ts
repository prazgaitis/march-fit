import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** The comments people see under a workout: not deleted, and not review notes. */
export async function countActivityComments(
  ctx: Pick<QueryCtx, "db">,
  activityId: Id<"activities">,
): Promise<number> {
  const rows = await ctx.db
    .query("comments")
    .withIndex("activityId", (q) => q.eq("activityId", activityId))
    .collect();
  return rows.filter(
    (row) => !row.deletedAt && (row.parentType ?? "activity") === "activity",
  ).length;
}
