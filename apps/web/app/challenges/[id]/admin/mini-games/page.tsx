"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation } from "@/lib/convex-auth-react";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import {
  Calendar,
  Gamepad2,
  Loader2,
  Plus,
  Target,
  Users,
  Zap,
} from "lucide-react";

import {
  dateOnlyToUtcMs,
  formatDateOnlyFromUtcMs,
  formatMonthDayFromUtcMs,
} from "@/lib/date-only";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type MiniGameType = "partner_week" | "hunt_week" | "pr_week";
type MiniGameStatus = "draft" | "active" | "calculating" | "completed";

const gameTypeInfo: Record<
  MiniGameType,
  { label: string; icon: typeof Users; description: string }
> = {
  partner_week: {
    label: "Partner Week",
    icon: Users,
    description: "Players paired by rank, earn % of partner's points",
  },
  hunt_week: {
    label: "Hunt Week",
    icon: Target,
    description: "Hunt the player above you, avoid being caught",
  },
  pr_week: {
    label: "PR Week",
    icon: Zap,
    description: "Beat your daily point PR for a bonus",
  },
};

const statusStyles: Record<MiniGameStatus, { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-zinc-700 text-zinc-300" },
  active: { label: "Active", className: "bg-emerald-500/20 text-emerald-400" },
  calculating: { label: "Calculating", className: "bg-amber-500/20 text-amber-400" },
  completed: { label: "Completed", className: "bg-blue-500/20 text-blue-400" },
};

type MiniGameListItem = {
  id: Id<"miniGames">;
  type: string;
  status: string;
  name: string;
  startsAt: number;
  endsAt: number;
  participantCount: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export default function MiniGamesAdminPage() {
  const params = useParams();
  const router = useRouter();
  const challengeId = params.id as string;

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isCreatingStandard, setIsCreatingStandard] = useState(false);
  const [newGame, setNewGame] = useState({
    type: "partner_week" as MiniGameType,
    name: "",
    startsAt: "",
    endsAt: "",
  });

  const miniGames = useQuery(api.queries.miniGames.list, {
    challengeId: challengeId as Id<"challenges">,
  });

  const challenge = useQuery(api.queries.challenges.getById, {
    challengeId: challengeId as Id<"challenges">,
  });

  const createMiniGame = useMutation(api.mutations.miniGames.create);

  const handleCreateStandardMiniGames = async () => {
    if (!challenge || !miniGames || isCreatingStandard) return;

    const challengeStartMs = dateOnlyToUtcMs(challenge.startDate);
    const challengeEndMs = dateOnlyToUtcMs(challenge.endDate);
    const existingKeys = new Set(
      miniGames.map((game: MiniGameListItem) => `${game.type}-${game.startsAt}-${game.endsAt}`)
    );

    const templates: Array<{
      type: MiniGameType;
      name: string;
      startOffsetDays: number;
      endOffsetDays: number;
      config: Record<string, number>;
    }> = [
      {
        type: "partner_week",
        name: "Partner Week",
        startOffsetDays: 7,
        endOffsetDays: 13,
        config: { bonusPercentage: 10 },
      },
      {
        type: "hunt_week",
        name: "Hunt Week",
        startOffsetDays: 14,
        endOffsetDays: 20,
        config: { catchBonus: 75, caughtPenalty: 25 },
      },
      {
        type: "pr_week",
        name: "PR Week",
        startOffsetDays: 21,
        endOffsetDays: 27,
        config: { prBonus: 100 },
      },
    ];

    let created = 0;
    let skippedExisting = 0;
    let skippedOutsideWindow = 0;
    let failed = 0;

    setIsCreatingStandard(true);
    try {
      for (const template of templates) {
        const startsAt = challengeStartMs + template.startOffsetDays * DAY_MS;
        const endsAt = challengeStartMs + template.endOffsetDays * DAY_MS;

        if (startsAt < challengeStartMs || endsAt > challengeEndMs || startsAt >= endsAt) {
          skippedOutsideWindow += 1;
          continue;
        }

        const key = `${template.type}-${startsAt}-${endsAt}`;
        if (existingKeys.has(key)) {
          skippedExisting += 1;
          continue;
        }

        try {
          await createMiniGame({
            challengeId: challengeId as Id<"challenges">,
            type: template.type,
            name: template.name,
            startsAt,
            endsAt,
            config: template.config,
          });
          existingKeys.add(key);
          created += 1;
        } catch (error) {
          failed += 1;
          console.error("Failed to create standard mini-game:", template.type, error);
        }
      }
    } finally {
      setIsCreatingStandard(false);
    }

    alert(
      `Standard mini-games setup complete.\nCreated: ${created}\nSkipped (already exists): ${skippedExisting}\nSkipped (outside challenge window): ${skippedOutsideWindow}\nFailed: ${failed}`
    );
  };

  const handleCreate = async () => {
    if (!newGame.name || !newGame.startsAt || !newGame.endsAt) return;

    try {
      await createMiniGame({
        challengeId: challengeId as Id<"challenges">,
        type: newGame.type,
        name: newGame.name,
        startsAt: dateOnlyToUtcMs(newGame.startsAt),
        endsAt: dateOnlyToUtcMs(newGame.endsAt),
      });

      setIsCreateOpen(false);
      setNewGame({
        type: "partner_week",
        name: "",
        startsAt: "",
        endsAt: "",
      });
    } catch (error) {
      console.error("Failed to create mini-game:", error);
      alert(error instanceof Error ? error.message : "Failed to create mini-game");
    }
  };

  if (!miniGames || !challenge) {
    return (
      <div className="flex items-center justify-center py-20 text-zinc-500">
        Loading...
      </div>
    );
  }

  // Calculate default dates for new game
  const getDefaultDates = () => {
    const now = new Date();
    const startMs = Math.max(now.getTime(), dateOnlyToUtcMs(challenge.startDate));
    const endMs = Math.min(startMs + 7 * 24 * 60 * 60 * 1000, dateOnlyToUtcMs(challenge.endDate));
    return {
      startsAt: formatDateOnlyFromUtcMs(startMs),
      endsAt: formatDateOnlyFromUtcMs(endMs),
    };
  };

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="text-xs text-zinc-500">
          {miniGames.length} mini-game{miniGames.length !== 1 ? "s" : ""}
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={handleCreateStandardMiniGames}
            disabled={isCreatingStandard}
            className="h-7 border border-zinc-700 px-3 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-70"
          >
            {isCreatingStandard ? (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            ) : (
              <Zap className="mr-1 h-3 w-3" />
            )}
            Add Standard Weeks
          </Button>

          <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
            <DialogTrigger asChild>
              <Button
                size="sm"
                className="h-7 bg-primary px-3 text-xs text-primary-foreground hover:bg-primary/90"
                onClick={() => {
                  const defaults = getDefaultDates();
                  setNewGame((prev) => ({
                    ...prev,
                    startsAt: defaults.startsAt,
                    endsAt: defaults.endsAt,
                  }));
                }}
              >
                <Plus className="mr-1 h-3 w-3" />
                New Mini-Game
              </Button>
            </DialogTrigger>
            <DialogContent className="border-zinc-800 bg-zinc-900">
            <DialogHeader>
              <DialogTitle className="text-zinc-100">Create Mini-Game</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label className="text-zinc-400">Type</Label>
                <Select
                  value={newGame.type}
                  onValueChange={(value: MiniGameType) =>
                    setNewGame((prev) => ({
                      ...prev,
                      type: value,
                      name: prev.name || gameTypeInfo[value].label,
                    }))
                  }
                >
                  <SelectTrigger className="border-zinc-700 bg-zinc-800 text-zinc-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-zinc-700 bg-zinc-800">
                    {Object.entries(gameTypeInfo).map(([type, info]) => (
                      <SelectItem
                        key={type}
                        value={type}
                        className="text-zinc-200 focus:bg-zinc-700 focus:text-zinc-100"
                      >
                        <div className="flex items-center gap-2">
                          <info.icon className="h-4 w-4" />
                          {info.label}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-zinc-500">
                  {gameTypeInfo[newGame.type].description}
                </p>
              </div>

              <div className="space-y-2">
                <Label className="text-zinc-400">Name</Label>
                <Input
                  value={newGame.name}
                  onChange={(e) =>
                    setNewGame((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="e.g., Partner Week #1"
                  className="border-zinc-700 bg-zinc-800 text-zinc-200 placeholder:text-zinc-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-zinc-400">Start Date</Label>
                  <Input
                    type="date"
                    value={newGame.startsAt}
                    onChange={(e) =>
                      setNewGame((prev) => ({ ...prev, startsAt: e.target.value }))
                    }
                    min={challenge.startDate}
                    max={challenge.endDate}
                    className="border-zinc-700 bg-zinc-800 text-zinc-200"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-zinc-400">End Date</Label>
                  <Input
                    type="date"
                    value={newGame.endsAt}
                    onChange={(e) =>
                      setNewGame((prev) => ({ ...prev, endsAt: e.target.value }))
                    }
                    min={newGame.startsAt || challenge.startDate}
                    max={challenge.endDate}
                    className="border-zinc-700 bg-zinc-800 text-zinc-200"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsCreateOpen(false)}
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleCreate}
                  disabled={!newGame.name || !newGame.startsAt || !newGame.endsAt}
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  Create
                </Button>
              </div>
            </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Games List */}
      {miniGames.length > 0 ? (
        <div className="space-y-2">
          {miniGames.map((game: MiniGameListItem) => {
            const typeInfo = gameTypeInfo[game.type as MiniGameType];
            const status = statusStyles[game.status as MiniGameStatus];
            const Icon = typeInfo.icon;

            return (
              <button
                key={game.id}
                onClick={() =>
                  router.push(`/challenges/${challengeId}/admin/mini-games/${game.id}`)
                }
                className="w-full rounded border border-zinc-800 bg-zinc-900 p-3 text-left transition-colors hover:border-zinc-700 hover:bg-zinc-800/50"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded bg-zinc-800">
                      <Icon className="h-4 w-4 text-primary" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-zinc-200">
                          {game.name}
                        </span>
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[10px] font-medium",
                            status.className
                          )}
                        >
                          {status.label}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-500">
                        {typeInfo.label}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="flex items-center gap-1 text-xs text-zinc-400">
                      <Calendar className="h-3 w-3" />
                      {formatMonthDayFromUtcMs(game.startsAt)} -{" "}
                      {formatMonthDayFromUtcMs(game.endsAt)}
                    </div>
                    <div className="mt-1 flex items-center justify-end gap-1 text-xs text-zinc-500">
                      <Users className="h-3 w-3" />
                      {game.participantCount} participants
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rounded border border-zinc-800 bg-zinc-900 p-8 text-center">
          <Gamepad2 className="mx-auto h-8 w-8 text-zinc-600" />
          <div className="mt-2 text-sm text-zinc-400">No mini-games yet</div>
          <div className="mt-1 text-xs text-zinc-500">
            Create a mini-game to add variety to your challenge
          </div>
        </div>
      )}

      {/* Game Types Legend */}
      <div className="rounded border border-zinc-800 bg-zinc-900 p-3">
        <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
          Game Types
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {Object.entries(gameTypeInfo).map(([type, info]) => (
            <div key={type} className="flex items-start gap-2">
              <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded bg-zinc-800">
                <info.icon className="h-3 w-3 text-zinc-400" />
              </div>
              <div>
                <div className="text-xs font-medium text-zinc-300">
                  {info.label}
                </div>
                <div className="text-[10px] text-zinc-500">{info.description}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
