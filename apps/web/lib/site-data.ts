import "server-only";

import { unstable_cache } from "next/cache";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { getConvexClient } from "./convex-server";

const HOUR = 60 * 60;

export interface FeaturedChallenge {
  id: Id<"challenges">;
  name: string;
  startDate: string;
  endDate: string;
  streakMinPoints: number;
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
 * The logged-out home page is loaded every minute by an uptime check, so it
 * reads a cached copy rather than the database on each visit.
 */
const loadFeatured = unstable_cache(
  (today: string): Promise<FeaturedChallenge | null> =>
    getConvexClient().query(api.queries.challenges.getFeatured, { today }),
  ["site-featured-challenge"],
  { revalidate: HOUR },
);

/** Null when nothing is open or the lookup fails, so the home page always renders. */
export async function getCachedFeaturedChallenge(): Promise<FeaturedChallenge | null> {
  try {
    return await loadFeatured(serverToday());
  } catch (error) {
    console.error("[home] featured challenge failed", error);
    return null;
  }
}
