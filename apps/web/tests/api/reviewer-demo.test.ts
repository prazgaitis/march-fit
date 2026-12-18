import { expect, it } from "vitest";
import { api, internal } from "@repo/backend";
import { formatDateOnlyFromUtcMs } from "@/lib/date-only";
import { createTestContext, createTestUser } from "../helpers/convex";

it("seeds one private, active challenge with scored posts for a dedicated reviewer", async () => {
  const t = createTestContext();
  const email = "review@example.invalid";
  const reviewerId = await createTestUser(t, { email });
  const today = formatDateOnlyFromUtcMs(Date.now());
  const seed = () => t.mutation(internal.mutations.challenges.seedReviewChallenge, { reviewerId, today });
  const challengeId = await seed();
  expect(await seed()).toBe(challengeId);
  expect((await t.run(ctx => ctx.db.get(challengeId)))?.visibility).toBe("private");
  const client = t.withIdentity({ subject: "review", email });
  expect(await client.query(api.queries.activities.currentMobileChallenge, { today })).toMatchObject({ challenge: { id: challengeId } });
  const rows = await client.query(api.queries.participations.getFullLeaderboard, { challengeId });
  expect(rows).toHaveLength(4);
  expect(rows.every(row => row.totalPoints > 0)).toBe(true);
  expect(await client.query(api.queries.algorithmicFeed.getRankedActivityIds, { challengeId })).toHaveLength(5);
  expect(await client.query(api.queries.achievements.getEarnedByUser, { userId: reviewerId, challengeId })).toHaveLength(1);
});
