"use client";

import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import { homeStories } from "@/lib/story-utils";
import { storyQueryOptions } from "./contract";

// The web adapter subscribes to the same source that the HTTP adapter reads.
export function useHomeStories(challengeId: string, showOptimized: boolean) {
  const algoFeedResult = useQuery(
    api.queries.algorithmicFeed.getAlgorithmicFeed,
    {
      challengeId: challengeId as Id<"challenges">,
      ...storyQueryOptions,
    },
  );

  return useMemo(
    () =>
      homeStories(
        (algoFeedResult?.page ?? []) as Parameters<typeof homeStories>[0],
        challengeId,
        showOptimized,
      ),
    [algoFeedResult, challengeId, showOptimized],
  );
}
