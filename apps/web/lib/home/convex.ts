import { buildStoriesFromFeed } from "@/lib/story-utils";
import type { Doc } from "@repo/backend/_generated/dataModel";
import { api } from "@repo/backend";
import type { FunctionReturnType } from "convex/server";
import { storyQueryOptions, type HomeContext } from "./contract";
import { fetchAuthQuery } from "@/lib/server-auth";
type FeedItem = {
  activity: Doc<"activities">;
  user: Pick<Doc<"users">, "name" | "username" | "avatarUrl"> | null;
  activityType: {
    name: string;
    scoringConfig?: Record<string, unknown>;
  } | null;
  mediaUrls: string[];
  likes: number;
  comments: number;
  likedByUser: boolean;
  reposts?: number;
  repostedByUser?: boolean;
};

export const homeData = {
  context: (today: string | null) =>
    fetchAuthQuery<HomeContext>(api.queries.activities.currentMobileChallenge, {
      today,
    }),
  stories: (challengeId: string) =>
    fetchAuthQuery<{ page: Parameters<typeof buildStoriesFromFeed>[0] }>(
      api.queries.algorithmicFeed.getAlgorithmicFeed,
      { challengeId, ...storyQueryOptions },
    ),
  standings: (challengeId: string) =>
    fetchAuthQuery<
      Array<{
        user: Pick<Doc<"users">, "name" | "username" | "avatarUrl"> & {
          id: string;
        };
        rank: number;
        totalPoints: number;
        currentStreak: number;
      }>
    >(api.queries.participations.getFullLeaderboard, { challengeId }),
  member: (challengeId: string, profileId: string) =>
    fetchAuthQuery<
      FunctionReturnType<typeof api.queries.participations.getMemberSummary>
    >(api.queries.participations.getMemberSummary, {
      challengeId,
      userId: profileId,
    }),
  awards: (challengeId: string, userId: string) =>
    fetchAuthQuery<
      Array<Pick<Doc<"achievements">, "name" | "bonusPoints"> | null>
    >(api.queries.achievements.getEarnedByUser, {
      challengeId,
      userId,
    }),
  async feed(
    challengeId: string,
    filter: string | null,
    cursor: string | null,
    userId?: string,
  ) {
    const feed: {
      page: FeedItem[];
      isDone?: boolean;
      continueCursor?: string;
    } =
      !userId && filter === "for_you"
        ? await fetchAuthQuery<{ page: FeedItem[] }>(
            api.queries.algorithmicFeed.getAlgorithmicFeed,
            { challengeId, resultLimit: 30 },
          )
        : await fetchAuthQuery<{
            page: FeedItem[];
            isDone: boolean;
            continueCursor: string;
          }>(api.queries.activities.getChallengeFeed, {
            challengeId,
            ...(userId
              ? { userId }
              : { followingOnly: filter === "following" }),
            paginationOpts: { numItems: 30, cursor: cursor },
          });
    return feed;
  },
};
