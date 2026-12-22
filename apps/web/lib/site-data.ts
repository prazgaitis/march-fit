import "server-only";

import { unstable_cache } from "next/cache";
import { api } from "@repo/backend";
import type { Doc, Id } from "@repo/backend/_generated/dataModel";

import { getConvexClient } from "./convex-server";

const HOUR = 60 * 60;

export interface FeaturedChallenge {
  id: Id<"challenges">;
  name: string;
  startDate: string;
  endDate: string;
  streakMinPoints: number;
}

interface PastSeason {
  name: string;
  endDate: string;
  people: number;
}

/**
 * Best guess at the visitor's date before their browser can say. Most members are
 * in US time zones, where the UTC date is already tomorrow each evening.
 */
export function serverToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
}

/** The public challenge to promote. Signed-in routing reads it fresh. */
export function getFeaturedChallenge(): Promise<FeaturedChallenge | null> {
  return getConvexClient().query(api.queries.challenges.getFeatured, { today: serverToday() });
}

/*
 * The logged-out home page is loaded every minute by an uptime check, so its
 * public data is cached rather than read from the database on each visit.
 */
const loadFeatured = unstable_cache(
  async (
    today: string,
  ): Promise<{ challenge: FeaturedChallenge; activities: Doc<"activityTypes">[] } | null> => {
    const convex = getConvexClient();
    const challenge: FeaturedChallenge | null = await convex.query(api.queries.challenges.getFeatured, { today });
    if (!challenge) return null;
    const activities = await convex.query(api.queries.activityTypes.getByChallengeId, {
      challengeId: challenge.id,
    });
    return { challenge, activities };
  },
  ["site-featured"],
  { revalidate: HOUR },
);

const loadPastSeasons = unstable_cache(
  async (): Promise<PastSeason[]> => {
    const challenges: Array<{ name: string; endDate: string; participantCount: number }> =
      await getConvexClient().query(api.queries.challenges.listPublic, {
      limit: 20,
    });
    return challenges
      .filter((c) => /^March Fitness \d{4}$/.test(c.name))
      .map((c) => ({ name: c.name, endDate: c.endDate, people: c.participantCount }))
      .sort((a, b) => a.endDate.localeCompare(b.endDate));
  },
  ["site-past-seasons"],
  { revalidate: 24 * HOUR },
);

/** Public home page content. Missing data hides a section instead of failing the page. */
export async function getHomeContent() {
  const today = serverToday();
  const [featured, seasons] = await Promise.all([
    loadFeatured(today).catch((error) => {
      console.error("[home] featured challenge failed", error);
      return null;
    }),
    loadPastSeasons().catch((error) => {
      console.error("[home] past seasons failed", error);
      return [] as PastSeason[];
    }),
  ]);
  return { today, featured, pastSeasons: seasons.filter((s) => s.endDate < today) };
}
