/** A single slide within a story — one media item from one activity */
export interface StorySlide {
  activityId: string;
  mediaUrl: string;
  videoUrl?: string;
  activityType: string | null;
  createdAt: number;
  pointsEarned: number;
  likes: number;
  comments: number;
  likedByUser: boolean;
}

/** One story per user, containing all their recent media slides */
export interface StoryItem {
  user: {
    id: string;
    name: string | null;
    username: string;
    avatarUrl: string | null;
  };
  challengeId: string;
  slides: StorySlide[];
}

export const storyQueryOptions = {
  includeEngagementCounts: true,
  includeMediaUrls: true,
  candidateLimit: 100,
} as const;

export type ChallengeSummary = {
  id: string;
  name: string;
  start: string;
  end: string;
};
export type HomeContext = {
  account: string;
  identity: { name: string; username: string; avatar?: string };
  challenge: ChallengeSummary | null;
  recentChallenge: ChallengeSummary | null;
  history: ChallengeSummary[];
  strava: boolean;
};
