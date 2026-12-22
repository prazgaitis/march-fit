'use client';

import { useEffect, useState } from 'react';
import { Calendar, Flame, Trophy, Users } from 'lucide-react';

import { useChallengeSummary } from './challenge-realtime-context';
import { SuggestedFollows } from './suggested-follows';
import { ActiveMiniGames } from '@/components/mini-games';
import { OnboardingCard } from './onboarding-card';
import { dateOnlyToUtcMs } from '@/lib/date-only';
import { formatPointsCompact } from '@/lib/points';

interface ChallengeSidebarProps {
  challengeId: string;
  currentUserId: string;
  challengeStartDate: string;
}

export function ChallengeSidebar({ challengeId, currentUserId, challengeStartDate }: ChallengeSidebarProps) {
  const { summary } = useChallengeSummary();
  const { stats } = summary;

  // Compute client-side only to avoid hydration mismatch (Date.now() differs server vs client)
  const [challengeStarted, setChallengeStarted] = useState(false);
  useEffect(() => {
    setChallengeStarted(dateOnlyToUtcMs(challengeStartDate) <= Date.now());
  }, [challengeStartDate]);

  return (
    <div className="space-y-4">
      <SuggestedFollows challengeId={challengeId} />

      <div>
        <div className="mb-4">
          <div className="text-xs font-medium uppercase tracking-widest text-[#9BA7BE]">
            Your points
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-[#F7F4F0]">
              {formatPointsCompact(stats.userPoints)}
            </span>
            {stats.totalParticipants > 0 && (() => {
              const avg = stats.totalPoints / stats.totalParticipants;
              const delta = stats.userPoints - avg;
              const isAbove = delta >= 0;
              return (
                <span className={`font-mono text-xs ${isAbove ? 'text-emerald-400' : 'text-red-400'}`}>
                  {isAbove ? '+' : ''}{formatPointsCompact(delta)} vs avg
                </span>
              );
            })()}
          </div>
        </div>

        {/* Streak & Rank — hero stats */}
        <div className="mb-3 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-[#ECD078]/20 bg-[#ECD078]/[0.08] p-3">
            <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-[#ECD078]/85">
              <Flame className="h-3.5 w-3.5" />
              Streak
            </div>
            <p className="mt-1 font-mono text-2xl font-bold text-[#ECD078]">
              {stats.userStreak}
            </p>
          </div>
          <div className="rounded-xl border border-[#D889A2]/20 bg-[#D889A2]/[0.08] p-3">
            <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-[#D889A2]/85">
              <Trophy className="h-3.5 w-3.5" />
              Rank
            </div>
            <p className="mt-1 font-mono text-2xl font-bold text-[#D889A2]">
              {stats.userRank ? `#${stats.userRank}` : '—'}
            </p>
          </div>
        </div>

        {/* Secondary stats — dimmer, smaller */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex items-center gap-2 rounded-xl border border-[#F7F4F0]/[0.08] bg-[#192030] px-3 py-2">
            <Users className="h-3.5 w-3.5 text-[#9BA7BE]" />
            <div>
              <span className="font-mono text-sm font-semibold text-[#F7F4F0]">{stats.totalParticipants}</span>
              <span className="ml-1.5 text-xs text-[#9BA7BE]">players</span>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-[#F7F4F0]/[0.08] bg-[#192030] px-3 py-2">
            <Calendar className="h-3.5 w-3.5 text-[#9BA7BE]" />
            <div>
              <span className="font-mono text-sm font-semibold text-[#F7F4F0]">{stats.daysRemaining}</span>
              <span className="ml-1.5 text-xs text-[#9BA7BE]">days left</span>
            </div>
          </div>
        </div>
      </div>

      {/* Active Mini-Games */}
      <ActiveMiniGames challengeId={challengeId} userId={currentUserId} />

      {challengeStarted && (
        <OnboardingCard challengeId={challengeId} userId={currentUserId} challengeStartDate={challengeStartDate} />
      )}
    </div>
  );
}
