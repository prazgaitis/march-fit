/**
 * Pure feed-scoring functions.
 *
 * These are intentionally free of any Convex imports so they can be
 * unit-tested without the Convex runtime and reused across queries,
 * mutations, and backfill scripts.
 */

// ── Content score ──────────────────────────────────────────────

export interface ContentScoreInput {
  hasDescription: boolean;
  mediaCount: number;
  pointsEarned: number;
  triggeredBonusCount: number;
  flagged: boolean;
  tagCount?: number;
}

const BASE_SCORE = 1;
const FLAG_PENALTY = -100;
export const DESCRIPTION_BOOST = 10;

function mediaBoost(count: number): number {
  return Math.min(count * 10, 30);
}

function pointsBoost(pointsEarned: number): number {
  if (pointsEarned <= 0) return 0;
  return Math.min(Math.log2(pointsEarned + 1) * 2, 12);
}

function bonusBoost(triggeredBonusCount: number): number {
  return Math.min(triggeredBonusCount * 4, 16);
}

export const TAG_BOOST_PER_TAG = 8;
export const TAG_BOOST_MAX = 24;

function tagBoost(tagCount: number): number {
  if (tagCount <= 0) return 0;
  return Math.min(tagCount * TAG_BOOST_PER_TAG, TAG_BOOST_MAX);
}

export function computeContentScore(input: ContentScoreInput): number {
  if (input.flagged) return BASE_SCORE + FLAG_PENALTY;

  return (
    BASE_SCORE +
    (input.hasDescription ? DESCRIPTION_BOOST : 0) +
    mediaBoost(input.mediaCount) +
    pointsBoost(input.pointsEarned) +
    bonusBoost(input.triggeredBonusCount) +
    tagBoost(input.tagCount ?? 0)
  );
}

// ── Engagement score ───────────────────────────────────────────

export interface EngagementScoreInput {
  likeCount: number;
  commentCount: number;
  repostCount?: number;
}

export function computeEngagementScore(input: EngagementScoreInput): number {
  return (
    Math.min(input.likeCount * 3, 30) +
    Math.min(input.commentCount * 5, 30) +
    Math.min((input.repostCount ?? 0) * 8, 40)
  );
}

// ── Combined static feed score (stored on activity) ────────────

export function computeFeedScore(
  content: ContentScoreInput,
  engagement: EngagementScoreInput,
): number {
  return computeContentScore(content) + computeEngagementScore(engagement);
}

// ── Time-bucketed feed rank (stored on activity) ────────────────
//
// dayBucket * FEED_RANK_BUCKET_SPAN + clamp(feedScore, 0, FEED_RANK_MAX_WITHIN_BUCKET)
//
// This keeps today's posts always above yesterday's in index order,
// while still ranking within a day by quality/engagement.

export const FEED_BUCKET_DURATION_MS = 24 * 60 * 60 * 1000;
export const FEED_RANK_BUCKET_SPAN = 100;
export const FEED_RANK_MAX_WITHIN_BUCKET = FEED_RANK_BUCKET_SPAN - 1;

export function getFeedDayBucket(createdAtMs: number): number {
  return Math.floor(createdAtMs / FEED_BUCKET_DURATION_MS);
}

export function clampFeedRankWithinBucket(feedScore: number): number {
  return Math.max(
    0,
    Math.min(FEED_RANK_MAX_WITHIN_BUCKET, Math.round(feedScore)),
  );
}

export function getRankInFeedBucket(
  feedRank: number,
  createdAtMs: number,
): number {
  return feedRank - getFeedDayBucket(createdAtMs) * FEED_RANK_BUCKET_SPAN;
}

export function computeFeedRank(
  feedScore: number,
  createdAtMs: number,
): number {
  const dayBucket = getFeedDayBucket(createdAtMs);
  const clamped = clampFeedRankWithinBucket(feedScore);
  return dayBucket * FEED_RANK_BUCKET_SPAN + clamped;
}

// ── Personalized rank (query time, per-viewer) ──────────────────

export const FOLLOWING_BOOST = 15;
export const MAX_AFFINITY_BOOST = 20;
export const MAX_AFFINITY_SCORE = 100;

export function computeAffinityBoost(affinityScore: number): number {
  if (affinityScore <= 0) return 0;
  const clampedScore = Math.min(MAX_AFFINITY_SCORE, affinityScore);
  return (clampedScore / MAX_AFFINITY_SCORE) * MAX_AFFINITY_BOOST;
}

export function computePersonalizedRank(
  feedRank: number,
  isFollowing: boolean,
  affinityScore: number = 0,
): number {
  return (
    feedRank +
    (isFollowing ? FOLLOWING_BOOST : 0) +
    computeAffinityBoost(affinityScore)
  );
}

// ── Final display score (query time, no decay) ─────────────────

export function computeDisplayScore(
  feedScore: number,
  isFollowing: boolean,
  affinityScore: number = 0,
): number {
  return (
    feedScore +
    (isFollowing ? FOLLOWING_BOOST : 0) +
    computeAffinityBoost(affinityScore)
  );
}

// ── Decayed display score (query time, for "For You" feed) ─────
//
// Quality decay: feedScore × 0.5^(ageHours / QUALITY_HALF_LIFE_HOURS)
// Freshness bonus: FRESHNESS_BONUS × 0.5^(ageHours / FRESHNESS_HALF_LIFE_HOURS)
// Final: (feedScore + freshnessBonus) × qualityDecay + social boosts × socialDecay

export const QUALITY_HALF_LIFE_HOURS = 18;
export const SOCIAL_HALF_LIFE_HOURS = 36;
export const FRESHNESS_BONUS = 15;
export const FRESHNESS_HALF_LIFE_HOURS = 6;

function halfLifeDecay(ageHours: number, halfLifeHours: number): number {
  if (ageHours <= 0) return 1;
  return Math.pow(0.5, ageHours / halfLifeHours);
}

export function computeDecayedScore(
  feedScore: number,
  ageMs: number,
  isFollowing: boolean,
  affinityScore: number = 0,
): number {
  const ageHours = Math.max(0, ageMs) / (1000 * 60 * 60);
  const qualityDecay = halfLifeDecay(ageHours, QUALITY_HALF_LIFE_HOURS);
  const freshnessBonus =
    FRESHNESS_BONUS * halfLifeDecay(ageHours, FRESHNESS_HALF_LIFE_HOURS);

  const decayed = (feedScore + freshnessBonus) * qualityDecay;

  const social = (isFollowing ? FOLLOWING_BOOST : 0) + computeAffinityBoost(affinityScore);
  return decayed + social * halfLifeDecay(ageHours, SOCIAL_HALF_LIFE_HOURS);
}

/**
 * Keep the top pick, then space out repeat authors when a competitive
 * alternative exists. Never discard posts or change an author's own order.
 */
export function orderForYou<
  T extends {
    activity: { userId: string; createdAt: number; flagged: boolean };
    displayScore: number;
  },
>(candidates: readonly T[], now: number): T[] {
  const remaining = [...candidates].sort(
    (a, b) => b.displayScore - a.displayScore,
  );
  const result: T[] = [];
  const recent = (item: T) => now - item.activity.createdAt <= 3_600_000;
  // Limit rearrangement to the first screenfuls. The tail stays in score order.
  while (remaining.length && result.length < 30) {
    const floor = remaining[0].displayScore * 0.6;
    const previous = result.slice(-9);
    const blocked = new Set(
      previous.slice(-2).map((item) => item.activity.userId),
    );
    const seen = new Set<string>();
    for (const { activity } of previous) {
      if (seen.has(activity.userId)) blocked.add(activity.userId);
      seen.add(activity.userId);
    }
    // Give a recent post a chance near the start of each half of the top ten.
    const seekRecent =
      (result.length === 2 || result.length === 7) &&
      !result.slice(-4).some(recent);
    let choice = -1;
    for (const [index, item] of remaining.entries()) {
      if (item.displayScore < floor) break;
      const author = item.activity.userId;
      if (blocked.has(author) || item.activity.flagged) continue;
      if (choice === -1) choice = index;
      if (!seekRecent || recent(item)) {
        choice = index;
        break;
      }
      blocked.add(author);
    }
    result.push(remaining.splice(Math.max(0, choice), 1)[0]);
  }
  return result.concat(remaining);
}
