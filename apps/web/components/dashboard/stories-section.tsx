"use client";

import { useState } from "react";
import { useHomeStories } from "@/lib/home/use-home-stories";
import { StoriesRow } from "./stories-row";
import { StoryViewer } from "./story-viewer";
import { useOptimizedMedia } from "@/hooks/use-optimized-media";

interface StoriesSectionProps {
  challengeId: string;
  challengeStartDate?: string;
  currentUser?: {
    id: string;
    name: string | null;
    username: string;
    avatarUrl: string | null;
  };
}

export function StoriesSection({
  challengeId,
  challengeStartDate,
  currentUser,
}: StoriesSectionProps) {
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const showOptimized = useOptimizedMedia();

  const stories = useHomeStories(challengeId, showOptimized);

  const handleStoryPress = (index: number) => {
    setViewerIndex(index);
    setViewerOpen(true);
  };

  return (
    <>
      <StoriesRow
        stories={stories}
        onStoryPress={handleStoryPress}
        currentUser={currentUser}
        challengeId={challengeId}
        challengeStartDate={challengeStartDate}
      />
      {stories.length > 0 && (
        <div className="-mx-4 border-b border-zinc-800" />
      )}
      <StoryViewer
        stories={stories}
        initialIndex={viewerIndex}
        open={viewerOpen}
        onClose={() => setViewerOpen(false)}
      />
    </>
  );
}
