"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { ArrowRightLeft, ChevronsUpDown, LayoutGrid, UserPlus } from "lucide-react";
import { api } from "@repo/backend";
import type { Doc, Id } from "@repo/backend/_generated/dataModel";

import { BrandTile } from "@/components/brand/brand-mark";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDateRange } from "@/lib/date-only";

const linkClass =
  "flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm text-[#9BA7BE] transition-colors hover:bg-[#F7F4F0]/[0.06] hover:text-[#F7F4F0]";

/** Links to the member's other challenges. Loads them only while it's on screen. */
export function ChallengeSwitchLinks({
  challengeId,
  currentUserId,
  onNavigate,
}: {
  challengeId: string;
  currentUserId: string;
  onNavigate?: () => void;
}) {
  const joined: Doc<"challenges">[] | undefined = useQuery(
    api.queries.participations.getUserChallenges,
    { userId: currentUserId as Id<"users"> },
  );
  const others = joined?.filter((c) => c._id !== challengeId).slice(0, 5) ?? [];

  return (
    <>
      {others.length > 0 && (
        <div className="mb-1 border-b border-white/[0.06] pb-1">
          {others.map((challenge) => (
            <Link
              key={challenge._id}
              href={`/challenges/${challenge._id}/dashboard`}
              onClick={onNavigate}
              className={linkClass}
            >
              <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              <span className="truncate">{challenge.name}</span>
            </Link>
          ))}
        </div>
      )}
      <Link
        href={`/challenges/${challengeId}/leaderboard-by-invite`}
        onClick={onNavigate}
        className={linkClass}
      >
        <UserPlus className="h-4 w-4 text-zinc-400" />
        Invite friends
      </Link>
      <Link href="/challenges" onClick={onNavigate} className={linkClass}>
        <LayoutGrid className="h-4 w-4 text-zinc-400" />
        All challenges
      </Link>
    </>
  );
}

export function ChallengeSwitcher({
  challenge,
  currentUserId,
  collapsed = false,
}: {
  challenge: { id: string; name: string; startDate: string; endDate: string };
  currentUserId: string;
  collapsed?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={collapsed ? `${challenge.name}, switch challenge` : undefined}
        className="flex w-full items-center gap-2.5 rounded-xl p-2 text-left transition-colors hover:bg-[#F7F4F0]/[0.05] focus-visible:outline-2 focus-visible:outline-[#ECD078]"
      >
        <BrandTile className="h-8 w-8 shrink-0" />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-display text-sm leading-tight text-[#F7F4F0]">
                {challenge.name}
              </span>
              <span className="mt-0.5 block truncate font-mono text-[11px] text-[#9BA7BE]">
                {formatDateRange(challenge.startDate, challenge.endDate)}
              </span>
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-[#9BA7BE]" />
          </>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-60 rounded-xl border-[#F7F4F0]/12 bg-[#192030] p-1.5 shadow-2xl"
      >
        <ChallengeSwitchLinks
          challengeId={challenge.id}
          currentUserId={currentUserId}
          onNavigate={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
