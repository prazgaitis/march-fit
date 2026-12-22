'use client';

import {
  PropsWithChildren,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useQuery } from 'convex/react';
import { api } from '@repo/backend';
import { memberStats } from '@/lib/challenge-stats';
import type { Id } from '@repo/backend/_generated/dataModel';

export interface ChallengeStats {
  totalParticipants: number;
  totalPoints: number;
  daysRemaining: number;
  userRank: number | null;
  userPoints: number;
  userStreak: number;
}

export interface ChallengeSummary {
  stats: ChallengeStats;
  latestActivityId: string | null;
  timestamp: string;
}

// --- Summary context (stats) ---
interface ChallengeSummaryContextValue {
  summary: ChallengeSummary;
  connectionState: 'connecting' | 'open' | 'error';
}

const ChallengeSummaryContext = createContext<
  ChallengeSummaryContextValue | undefined
>(undefined);

// --- Activity notification context (lightweight, changes less often) ---
interface ActivityNotificationContextValue {
  hasNewActivity: boolean;
  acknowledgeActivity: () => void;
}

const ActivityNotificationContext = createContext<
  ActivityNotificationContextValue | undefined
>(undefined);

interface ChallengeRealtimeProviderProps extends PropsWithChildren {
  challengeId: string;
  userId: string;
  initialSummary: ChallengeSummary;
}

export function ChallengeRealtimeProvider({
  challengeId,
  userId,
  initialSummary,
  children,
}: ChallengeRealtimeProviderProps) {
  const [hasNewActivity, setHasNewActivity] = useState(false);
  const [lastSeenActivityId, setLastActivityId] = useState<string | null>(
    initialSummary.latestActivityId
  );

  // Use Convex query for live updates
  const challengeSummary = useQuery(
    api.queries.challenges.getDashboardSummary,
    { challengeId: challengeId as Id<"challenges"> },
  );
  const participation = useQuery(
    api.queries.participations.getByUserAndChallenge,
    {
      challengeId: challengeId as Id<"challenges">,
      userId: userId as Id<"users">,
    },
  );
  const isLive = challengeSummary !== undefined && participation !== undefined;

  const summary: ChallengeSummary = useMemo(() => {
    if (challengeSummary === undefined || participation === undefined) {
      return initialSummary;
    }

    return {
        stats: {
            ...initialSummary.stats,
            ...memberStats(challengeSummary.pointTotals, participation),
        },
        latestActivityId: challengeSummary.latestActivityId,
        timestamp: new Date().toISOString(),
    };
  }, [challengeSummary, participation, initialSummary]);

  useEffect(() => {
    if (
      summary.latestActivityId &&
      summary.latestActivityId !== lastSeenActivityId
    ) {
      setLastActivityId(summary.latestActivityId);
      setHasNewActivity(true);
    }
  }, [summary.latestActivityId, lastSeenActivityId]);

  const acknowledgeActivity = useCallback(() => {
    setHasNewActivity(false);
  }, []);

  // Split into two stable context values so consumers re-render independently
  const summaryValue = useMemo(
    () => ({
      summary,
      connectionState: (isLive ? 'open' : 'connecting') as 'connecting' | 'open' | 'error',
    }),
    [summary, isLive],
  );

  const notificationValue = useMemo(
    () => ({
      hasNewActivity,
      acknowledgeActivity,
    }),
    [hasNewActivity, acknowledgeActivity],
  );

  return (
    <ChallengeSummaryContext.Provider value={summaryValue}>
      <ActivityNotificationContext.Provider value={notificationValue}>
        {children}
      </ActivityNotificationContext.Provider>
    </ChallengeSummaryContext.Provider>
  );
}

/**
 * Use for components that need the summary stats.
 * Re-renders on every Convex update.
 */
export function useChallengeSummary() {
  const context = useContext(ChallengeSummaryContext);
  if (!context) {
    throw new Error(
      'useChallengeSummary must be used within a ChallengeRealtimeProvider',
    );
  }
  return context;
}

/**
 * Use for components that only need to know about new activity notifications.
 * Only re-renders when hasNewActivity changes — not on every leaderboard update.
 */
export function useActivityNotification() {
  const context = useContext(ActivityNotificationContext);
  if (!context) {
    throw new Error(
      'useActivityNotification must be used within a ChallengeRealtimeProvider',
    );
  }
  return context;
}

/**
 * @deprecated Use useChallengeSummary() or useActivityNotification() instead.
 * Kept for backward compatibility — subscribes to both contexts.
 */
export function useChallengeRealtime() {
  const { summary, connectionState } = useChallengeSummary();
  const { hasNewActivity, acknowledgeActivity } = useActivityNotification();
  return { summary, hasNewActivity, acknowledgeActivity, connectionState };
}
