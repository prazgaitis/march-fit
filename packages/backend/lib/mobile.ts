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
  // A local day can begin at UTC+14 and end at UTC-12.
  const hours = (Date.now() - dateOnlyToUtcMs(today)) / 3_600_000;
  if (!validDay(today) || hours < -14 || hours >= 36) {
    throw new Error("Invalid local day");
  }
  const memberships = await ctx.db
    .query("userChallenges")
    .withIndex("userId", (q) => q.eq("userId", user._id))
    .collect();
  const challenges = await Promise.all(
    memberships.filter((m) => !m.leftAt).map((m) => ctx.db.get(m.challengeId)),
  );
  const history = challenges.flatMap((c) => {
    if (!c) return [];
    const end = normalizeDateOnlyInput(c.endDate);
    if (!c.finishedAt && end >= today) return [];
    return [{ id: c._id, name: c.name, start: normalizeDateOnlyInput(c.startDate), end }];
  }).sort((a, b) => b.start.localeCompare(a.start));
  const active = challenges
    .flatMap((c) => {
      if (!c || c.finishedAt) return [];
      const start = normalizeDateOnlyInput(c.startDate);
      const end = normalizeDateOnlyInput(c.endDate);
      return start <= today &&
        dateOnlyToUtcMs(today) - dateOnlyToUtcMs(end) <= 2 * 86400000
        ? [{ id: c._id, name: c.name, start, end }]
        : [];
    })
    .sort((a, b) => b.start.localeCompare(a.start));
  const upcoming = challenges
    .flatMap((c) => {
      if (!c || c.finishedAt) return [];
      const start = normalizeDateOnlyInput(c.startDate);
      return start > today
        ? [{ id: c._id, name: c.name, start, end: normalizeDateOnlyInput(c.endDate) }]
        : [];
    })
    .sort((a, b) => a.start.localeCompare(b.start));
  const integrations = await ctx.db
    .query("userIntegrations")
    .withIndex("userId", (q) => q.eq("userId", user._id))
    .collect();
  return {
    account: user._id,
    identity: { name: user.name || user.username, username: user.username, avatar: user.avatarUrl },
    history,
    challenge: active.find((c) => today <= c.end) ?? null,
    upcoming,
    // Only backfill the most recently ended challenge during a two-day grace period.
    recentChallenge:
      active
        .filter((c) => c.end < today)
        .sort((a, b) => b.end.localeCompare(a.end))[0] ?? null,
    strava: integrations.some((i) => i.service === "strava" && !i.revoked),
  };
}
