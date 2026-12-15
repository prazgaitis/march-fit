import type { QueryCtx } from "../_generated/server";
import { requireCurrentUser } from "./ids";
import {
  normalizeDateOnlyInput,
  dateOnlyToUtcMs,
  formatDateOnlyFromUtcMs,
} from "./dateOnly";

export function validDay(day: string) {
  return !!day && formatDateOnlyFromUtcMs(dateOnlyToUtcMs(day)) === day;
}

export async function mobileContext(ctx: QueryCtx, today: string) {
  const user = await requireCurrentUser(ctx);
  if (
    !validDay(today) ||
    Math.abs(Date.now() - dateOnlyToUtcMs(today)) > 36 * 3600000
  ) {
    throw new Error("Invalid local day");
  }
  const memberships = await ctx.db
    .query("userChallenges")
    .withIndex("userId", (q) => q.eq("userId", user._id))
    .collect();
  const challenges = await Promise.all(
    memberships.filter((m) => !m.leftAt).map((m) => ctx.db.get(m.challengeId)),
  );
  const active = challenges
    .flatMap((c) => {
      if (!c || c.finishedAt) return [];
      const start = normalizeDateOnlyInput(c.startDate);
      const end = normalizeDateOnlyInput(c.endDate);
      return start <= today && today <= end
        ? [{ id: c._id, name: c.name, start, end }]
        : [];
    })
    .sort((a, b) => b.start.localeCompare(a.start));
  const integrations = await ctx.db
    .query("userIntegrations")
    .withIndex("userId", (q) => q.eq("userId", user._id))
    .collect();
  return {
    account: user._id,
    challenge: active[0] ?? null,
    strava: integrations.some((i) => i.service === "strava" && !i.revoked),
  };
}
