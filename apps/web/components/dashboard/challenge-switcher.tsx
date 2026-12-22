"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { ChevronsUpDown, LayoutGrid, UserPlus } from "lucide-react";
import { api } from "@repo/backend";
import type { Doc, Id } from "@repo/backend/_generated/dataModel";

import { BrandTile } from "@/components/brand/brand-mark";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDateRange } from "@/lib/date-only";

const linkClass =
  "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white";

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
      {others.map((challenge) => (
        <Link
          key={challenge._id}
          href={`/challenges/${challenge._id}/dashboard`}
          onClick={onNavigate}
          className={linkClass}
        >
          Switch to {challenge.name}
        </Link>
      ))}
      <Link
        href={`/challenges/${challengeId}/leaderboard-by-invite`}
        onClick={onNavigate}
        className={linkClass}
      >
        <UserPlus className="h-4 w-4" />
        Invite friends
      </Link>
      <Link href="/challenges" onClick={onNavigate} className={linkClass}>
        <LayoutGrid className="h-4 w-4" />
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
        className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-zinc-900 focus-visible:outline-2 focus-visible:outline-white"
      >
        <BrandTile className="shrink-0" />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold leading-tight text-white">{challenge.name}</span>
              <span className="mt-0.5 block text-xs text-zinc-500">
                {formatDateRange(challenge.startDate, challenge.endDate)}
              </span>
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-zinc-500" />
          </>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 border-zinc-800 bg-zinc-900 p-1">
        <ChallengeSwitchLinks
          challengeId={challenge.id}
          currentUserId={currentUserId}
          onNavigate={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
