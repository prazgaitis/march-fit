"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { useQuery } from "convex/react";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/user-avatar";
import {
  filterLeaderboardUsers,
  type SearchableLeaderboardEntry,
} from "./user-search-filter";

interface UserSearchProps {
  challengeId: string;
}

export function UserSearch({ challengeId }: UserSearchProps) {
  const [query, setQuery] = useState("");
  // Load on focus so results are ready by the first keystroke, without keeping
  // the full leaderboard live on every dashboard.
  const [active, setActive] = useState(false);
  const leaderboard = useQuery(
    api.queries.participations.getFullLeaderboard,
    active ? { challengeId: challengeId as Id<"challenges"> } : "skip",
  ) as SearchableLeaderboardEntry[] | undefined;

  const filteredUsers = useMemo(() => {
    return filterLeaderboardUsers(leaderboard, query);
  }, [query, leaderboard]);

  return (
    <div className="relative">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="text"
          placeholder="Search users..."
          value={query}
          onChange={(e) => {
            setActive(true);
            setQuery(e.target.value);
          }}
          onFocus={() => setActive(true)}
          onBlur={() => {
            if (!query.trim()) setActive(false);
          }}
          className="h-10 rounded-xl border-[#F7F4F0]/10 bg-[#192030] pl-10 pr-4 text-sm text-[#F7F4F0] placeholder:text-[#9BA7BE]/70 focus-visible:ring-[#ECD078]/35"
        />
      </div>

      {query.trim() && (
        <div className="absolute left-0 right-0 top-full z-10 mt-2 rounded-xl border border-[#F7F4F0]/12 bg-[#192030] p-2 shadow-xl">
          {leaderboard === undefined ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              Searching...
            </p>
          ) : filteredUsers.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              No users found
            </p>
          ) : (
            <ul className="space-y-1">
              {filteredUsers.map((entry) => (
                <li key={entry.user.id}>
                  <Link
                    href={`/challenges/${challengeId}/users/${entry.user.id}`}
                    className="flex items-center gap-3 rounded-lg px-3 py-2 transition hover:bg-zinc-800"
                    onClick={() => setQuery("")}
                  >
                    <UserAvatar
                      user={{
                        id: entry.user.id,
                        name: entry.user.name,
                        username: entry.user.username,
                        avatarUrl: entry.user.avatarUrl,
                      }}
                      challengeId={challengeId}
                      size="sm"
                      disableLink
                    />
                    <div className="flex-1 overflow-hidden">
                      <p className="truncate text-sm font-medium text-white">
                        {entry.user.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        @{entry.user.username} · {entry.totalPoints.toFixed(0)} pts
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
