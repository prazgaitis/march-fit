"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation } from "@/lib/convex-auth-react";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import {
  dateOnlyToUtcMs,
  formatDateOnlyFromUtcMs,
  formatMonthDayFromUtcMs,
  formatDateShortFromUtcMs,
} from "@/lib/date-only";
import {
  ArrowLeft,
  Calendar,
  Check,
  Eye,
  Loader2,
  Pencil,
  Play,
  Square,
  Target,
  Trash2,
  Trophy,
  User,
  Users,
  X,
  Zap,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type MiniGameType = "partner_week" | "hunt_week" | "pr_week";
type MiniGameStatus = "draft" | "active" | "calculating" | "completed";
type PreviewUser = { id?: string; name?: string; username?: string } | null | undefined;

type StartPreviewAssignment = {
  rank?: number;
  points?: number;
  dailyPr?: number;
  user?: PreviewUser;
  partnerUser?: PreviewUser;
  preyUser?: PreviewUser;
  hunterUser?: PreviewUser;
};

type EndPreviewOutcome = {
  bonusPoints?: number;
  partnerWeekPoints?: number;
  initialRank?: number;
  currentRank?: number;
  caughtPrey?: boolean;
  wasCaught?: boolean;
  initialPr?: number;
  weekMaxPoints?: number;
  hitPr?: boolean;
  user?: PreviewUser;
  partnerUser?: PreviewUser;
  preyUser?: PreviewUser;
  hunterUser?: PreviewUser;
};

type ExcludedUser = {
  user: PreviewUser;
  totalPoints: number;
};

type StartPreviewData = {
  type: MiniGameType;
  participantCount: number;
  assignments: StartPreviewAssignment[];
  excludedUsers: ExcludedUser[];
};

type EndPreviewData = {
  type: MiniGameType;
  participantCount: number;
  totalBonusPoints: number;
  outcomes: EndPreviewOutcome[];
};

type MiniGameParticipant = {
  id: string;
  currentPoints?: number;
  initialState: {
    rank?: number;
    points?: number;
    dailyPr?: number;
  };
  finalState?: {
    rank?: number;
    points?: number;
  } | null;
  outcome: {
    partnerWeekPoints?: number;
    caughtPrey?: boolean;
    wasCaught?: boolean;
    weekMaxPoints?: number;
    hitPr?: boolean;
  } | null;
  bonusPoints?: number;
  user?: { id?: string; name?: string; username: string; avatarUrl?: string };
  partnerUser?: { id?: string; name?: string; username: string; avatarUrl?: string };
  preyUser?: { id?: string; name?: string; username: string; avatarUrl?: string };
  hunterUser?: { id?: string; name?: string; username: string; avatarUrl?: string };
};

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

export default function MiniGameDetailPage() {
  const params = useParams();
  const router = useRouter();
  const challengeId = params.id as string;
  const gameId = params.gameId as string;
  const miniGameId = gameId as Id<"miniGames">;
  const [isStartPreviewOpen, setIsStartPreviewOpen] = useState(false);
  const [isEndPreviewOpen, setIsEndPreviewOpen] = useState(false);
  const [isRevokingAwards, setIsRevokingAwards] = useState(false);

  const miniGame = useQuery(api.queries.miniGames.getById, {
    miniGameId,
  });
  const startPreview = useQuery(
    api.queries.miniGames.previewStart,
    isStartPreviewOpen && miniGame?.status === "draft" ? { miniGameId } : "skip"
  ) as StartPreviewData | undefined;
  const endPreview = useQuery(
    api.queries.miniGames.previewEnd,
    miniGame?.status === "active" ? { miniGameId } : "skip"
  ) as EndPreviewData | undefined;

  const startMiniGame = useMutation(api.mutations.miniGames.start);
  const endMiniGame = useMutation(api.mutations.miniGames.end);
  const deleteMiniGame = useMutation(api.mutations.miniGames.remove);
  const cancelMiniGame = useMutation(api.mutations.miniGames.cancel);
  const updateMiniGame = useMutation(api.mutations.miniGames.update);
  const revokeMiniGameAwards = useMutation(api.mutations.miniGames.revokeAwards);

  const [isEditingDates, setIsEditingDates] = useState(false);
  const [editStartsAt, setEditStartsAt] = useState("");
  const [editEndsAt, setEditEndsAt] = useState("");

  const displayName = (user?: PreviewUser) =>
    user?.name || user?.username || "Unknown";
  const formatPoints = (value: number | null | undefined) =>
    (value ?? 0).toFixed(2);

  const handleStart = async () => {
    try {
      await startMiniGame({ miniGameId });
    } catch (error) {
      console.error("Failed to start mini-game:", error);
      alert(error instanceof Error ? error.message : "Failed to start mini-game");
    }
  };

  const handleEnd = async () => {
    try {
      await endMiniGame({ miniGameId });
    } catch (error) {
      console.error("Failed to end mini-game:", error);
      alert(error instanceof Error ? error.message : "Failed to end mini-game");
    }
  };

  const handleDelete = async () => {
    try {
      await deleteMiniGame({ miniGameId });
      router.push(`/challenges/${challengeId}/admin/mini-games`);
    } catch (error) {
      console.error("Failed to delete mini-game:", error);
      alert(error instanceof Error ? error.message : "Failed to delete mini-game");
    }
  };

  const handleCancel = async () => {
    try {
      await cancelMiniGame({ miniGameId });
      router.push(`/challenges/${challengeId}/admin/mini-games`);
    } catch (error) {
      console.error("Failed to cancel mini-game:", error);
      alert(error instanceof Error ? error.message : "Failed to cancel mini-game");
    }
  };

  const handleRevokeAwards = async () => {
    setIsRevokingAwards(true);
    try {
      await revokeMiniGameAwards({ miniGameId });
    } catch (error) {
      console.error("Failed to revoke mini-game awards:", error);
      alert(error instanceof Error ? error.message : "Failed to revoke mini-game awards");
    } finally {
      setIsRevokingAwards(false);
    }
  };

  if (!miniGame) {
    return (
      <div className="flex items-center justify-center py-20 text-zinc-500">
        Loading...
      </div>
    );
  }

  const typeInfo = gameTypeInfo[miniGame.type as MiniGameType];
  const status = statusStyles[miniGame.status as MiniGameStatus];
  const Icon = typeInfo.icon;
  const config = miniGame.config as Record<string, number> | undefined;

  return (
    <div className="space-y-4">
      {/* Back Button */}
      <button
        onClick={() => router.push(`/challenges/${challengeId}/admin/mini-games`)}
        className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
      >
        <ArrowLeft className="h-3 w-3" />
        Back to Mini-Games
      </button>

      {/* Header */}
      <div className="rounded border border-zinc-800 bg-zinc-900 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded bg-zinc-800">
              <Icon className="h-5 w-5 text-primary" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold text-zinc-100">
                  {miniGame.name}
                </h1>
                <span
                  className={cn(
                    "rounded px-2 py-0.5 text-xs font-medium",
                    status.className
                  )}
                >
                  {status.label}
                </span>
              </div>
              <div className="mt-1 text-sm text-zinc-500">{typeInfo.label}</div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-1 sm:items-end">
            <div className="flex flex-wrap items-center gap-2">
            {miniGame.status === "draft" && (
              <>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                    >
                      <Trash2 className="mr-1 h-3 w-3" />
                      Delete
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="border-zinc-800 bg-zinc-900">
                    <AlertDialogHeader>
                      <AlertDialogTitle className="text-zinc-100">
                        Delete Mini-Game?
                      </AlertDialogTitle>
                      <AlertDialogDescription className="text-zinc-400">
                        This will permanently delete &quot;{miniGame.name}&quot;. This
                        action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700">
                        Cancel
                      </AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleDelete}
                        className="bg-red-500 text-white hover:bg-red-600"
                      >
                        Delete
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                <Dialog open={isStartPreviewOpen} onOpenChange={setIsStartPreviewOpen}>
                  <DialogTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-zinc-300 hover:bg-zinc-800"
                    >
                      <Eye className="mr-1 h-3 w-3" />
                      Preview Start
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-h-[80vh] overflow-y-auto border-zinc-800 bg-zinc-900 sm:max-w-3xl">
                    <DialogHeader>
                      <DialogTitle className="text-zinc-100">Start Preview</DialogTitle>
                    </DialogHeader>
                    {!startPreview ? (
                      <div className="flex items-center gap-2 py-6 text-sm text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading preview...
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="text-xs text-zinc-500">
                          {startPreview.participantCount} participant
                          {startPreview.participantCount === 1 ? "" : "s"} will be assigned.
                        </div>
                        <div className="overflow-x-auto rounded border border-zinc-800">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-zinc-800/70 text-zinc-400">
                              <tr>
                                <th className="px-2 py-1.5">Rank</th>
                                <th className="px-2 py-1.5">User</th>
                                <th className="px-2 py-1.5">Points</th>
                                {startPreview.type === "partner_week" && (
                                  <th className="px-2 py-1.5">Partner</th>
                                )}
                                {startPreview.type === "hunt_week" && (
                                  <>
                                    <th className="px-2 py-1.5">Prey</th>
                                    <th className="px-2 py-1.5">Hunter</th>
                                  </>
                                )}
                                {startPreview.type === "pr_week" && (
                                  <th className="px-2 py-1.5">Starting PR</th>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-800">
                              {startPreview.assignments.map((row, index) => (
                                <tr key={`${index}-${row.rank ?? 0}`} className="text-zinc-200">
                                  <td className="px-2 py-1.5 font-mono text-zinc-400">
                                    {row.rank ?? "-"}
                                  </td>
                                  <td className="px-2 py-1.5">{displayName(row.user)}</td>
                                  <td className="px-2 py-1.5 font-mono">{row.points ?? 0}</td>
                                  {startPreview.type === "partner_week" && (
                                    <td className="px-2 py-1.5">{displayName(row.partnerUser)}</td>
                                  )}
                                  {startPreview.type === "hunt_week" && (
                                    <>
                                      <td className="px-2 py-1.5">{displayName(row.preyUser)}</td>
                                      <td className="px-2 py-1.5">{displayName(row.hunterUser)}</td>
                                    </>
                                  )}
                                  {startPreview.type === "pr_week" && (
                                    <td className="px-2 py-1.5 font-mono">
                                      {row.dailyPr ?? 0}
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {startPreview.excludedUsers.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-amber-400">
                              {startPreview.excludedUsers.length} unpaid participant
                              {startPreview.excludedUsers.length === 1 ? "" : "s"} excluded
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {startPreview.excludedUsers.map((excluded, i) => (
                                <span
                                  key={i}
                                  className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400"
                                >
                                  {displayName(excluded.user)}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        <div className="text-xs text-zinc-500">
                          This preview is read-only. Starting the game will lock these assignments.
                        </div>
                      </div>
                    )}
                  </DialogContent>
                </Dialog>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="sm"
                      className="h-8 bg-emerald-500 text-white hover:bg-emerald-400"
                    >
                      <Play className="mr-1 h-3 w-3" />
                      Start Game
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="border-zinc-800 bg-zinc-900">
                    <AlertDialogHeader>
                      <AlertDialogTitle className="text-zinc-100">
                        Start Mini-Game?
                      </AlertDialogTitle>
                      <AlertDialogDescription className="text-zinc-400">
                        This will capture the current leaderboard and create pairings/assignments
                        for all participants. Once started, the game cannot be edited.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700">
                        Cancel
                      </AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleStart}
                        className="bg-emerald-500 text-white hover:bg-emerald-400"
                      >
                        Start Game
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}

            {miniGame.status === "active" && (
              <>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                    >
                      <X className="mr-1 h-3 w-3" />
                      Cancel Game
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="border-zinc-800 bg-zinc-900">
                    <AlertDialogHeader>
                      <AlertDialogTitle className="text-zinc-100">
                        Cancel Mini-Game?
                      </AlertDialogTitle>
                      <AlertDialogDescription className="text-zinc-400">
                        This will cancel &quot;{miniGame.name}&quot; without awarding any
                        bonus points. All participant assignments will be deleted. This
                        action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700">
                        Keep Game
                      </AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleCancel}
                        className="bg-red-500 text-white hover:bg-red-600"
                      >
                        Cancel Game
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                <Dialog open={isEndPreviewOpen} onOpenChange={setIsEndPreviewOpen}>
                  <DialogTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-zinc-300 hover:bg-zinc-800"
                    >
                      <Eye className="mr-1 h-3 w-3" />
                      Preview End
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-h-[80vh] overflow-y-auto border-zinc-800 bg-zinc-900 sm:max-w-3xl">
                    <DialogHeader>
                      <DialogTitle className="text-zinc-100">End Preview</DialogTitle>
                    </DialogHeader>
                    {!endPreview ? (
                      <div className="flex items-center gap-2 py-6 text-sm text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading preview...
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between text-xs text-zinc-500">
                          <span>
                            {endPreview.participantCount} participant
                            {endPreview.participantCount === 1 ? "" : "s"} evaluated
                          </span>
                          <span className="font-mono text-zinc-300">
                            Total Bonus:{" "}
                            {endPreview.totalBonusPoints > 0 ? "+" : ""}
                            {endPreview.totalBonusPoints}
                          </span>
                        </div>
                        <div className="overflow-x-auto rounded border border-zinc-800">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-zinc-800/70 text-zinc-400">
                              <tr>
                                <th className="px-2 py-1.5">User</th>
                                {endPreview.type === "partner_week" && (
                                  <>
                                    <th className="px-2 py-1.5">Partner</th>
                                    <th className="px-2 py-1.5">Partner Pts</th>
                                  </>
                                )}
                                {endPreview.type === "hunt_week" && (
                                  <>
                                    <th className="px-2 py-1.5">Rank</th>
                                    <th className="px-2 py-1.5">Caught</th>
                                    <th className="px-2 py-1.5">Hunted</th>
                                  </>
                                )}
                                {endPreview.type === "pr_week" && (
                                  <>
                                    <th className="px-2 py-1.5">Initial PR</th>
                                    <th className="px-2 py-1.5">Week Max</th>
                                    <th className="px-2 py-1.5">Hit PR</th>
                                  </>
                                )}
                                <th className="px-2 py-1.5">Bonus</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-800">
                              {endPreview.outcomes.map((row, index) => (
                                <tr key={`${index}-${row.bonusPoints ?? 0}`} className="text-zinc-200">
                                  <td className="px-2 py-1.5">{displayName(row.user)}</td>
                                  {endPreview.type === "partner_week" && (
                                    <>
                                      <td className="px-2 py-1.5">{displayName(row.partnerUser)}</td>
                                      <td className="px-2 py-1.5 font-mono">
                                        {row.partnerWeekPoints ?? 0}
                                      </td>
                                    </>
                                  )}
                                  {endPreview.type === "hunt_week" && (
                                    <>
                                      <td className="px-2 py-1.5 font-mono">
                                        {row.initialRank ?? "-"} → {row.currentRank ?? "-"}
                                      </td>
                                      <td className="px-2 py-1.5">
                                        {row.caughtPrey ? "Yes" : "No"}
                                      </td>
                                      <td className="px-2 py-1.5">
                                        {row.wasCaught ? "Yes" : "No"}
                                      </td>
                                    </>
                                  )}
                                  {endPreview.type === "pr_week" && (
                                    <>
                                      <td className="px-2 py-1.5 font-mono">{row.initialPr ?? 0}</td>
                                      <td className="px-2 py-1.5 font-mono">{row.weekMaxPoints ?? 0}</td>
                                      <td className="px-2 py-1.5">{row.hitPr ? "Yes" : "No"}</td>
                                    </>
                                  )}
                                  <td className="px-2 py-1.5 font-mono">
                                    {(row.bonusPoints ?? 0) > 0 ? "+" : ""}
                                    {row.bonusPoints ?? 0}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div className="text-xs text-zinc-500">
                          This preview is read-only. Ending the game will apply these bonus outcomes.
                        </div>
                      </div>
                    )}
                  </DialogContent>
                </Dialog>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="sm"
                      className="h-8 bg-primary text-primary-foreground hover:bg-primary/90"
                    >
                      <Square className="mr-1 h-3 w-3" />
                      End Game
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="border-zinc-800 bg-zinc-900">
                    <AlertDialogHeader>
                      <AlertDialogTitle className="text-zinc-100">
                        End Mini-Game?
                      </AlertDialogTitle>
                      <AlertDialogDescription className="text-zinc-400">
                        This will calculate outcomes and award bonus points to all
                        participants. This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700">
                        Cancel
                      </AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleEnd}
                        className="bg-primary text-primary-foreground hover:bg-primary/90"
                      >
                        End Game
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
            </div>
            {miniGame.status === "draft" && (
              <div className="text-[10px] text-zinc-500 sm:text-right">
                Preview Start shows proposed assignments without starting the game.
              </div>
            )}
            {miniGame.status === "active" && (
              <div className="text-[10px] text-zinc-500 sm:text-right">
                Table and Preview End show projected bonuses without ending the game.
              </div>
            )}
            {miniGame.status === "completed" && (
              <div className="text-[10px] text-zinc-500 sm:text-right">
                Revoke Awards removes bonus activities and reopens the game for recalculation.
              </div>
            )}
          </div>
        </div>

        {/* Details */}
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="flex items-center gap-2 text-sm">
            <Calendar className="h-4 w-4 text-zinc-500" />
            <span className="text-zinc-400">Period:</span>
            {isEditingDates ? (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={editStartsAt}
                  onChange={(e) => setEditStartsAt(e.target.value)}
                  className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200"
                  disabled={miniGame.status === "active"}
                />
                <span className="text-zinc-500">-</span>
                <input
                  type="date"
                  value={editEndsAt}
                  onChange={(e) => setEditEndsAt(e.target.value)}
                  className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 w-6 p-0 text-emerald-400 hover:text-emerald-300"
                  onClick={async () => {
                    try {
                      await updateMiniGame({
                        miniGameId,
                        ...(miniGame.status !== "active" && editStartsAt
                          ? { startsAt: dateOnlyToUtcMs(editStartsAt) }
                          : {}),
                        ...(editEndsAt
                          ? { endsAt: dateOnlyToUtcMs(editEndsAt) }
                          : {}),
                      });
                      setIsEditingDates(false);
                    } catch (err) {
                      alert(
                        err instanceof Error ? err.message : "Failed to update dates"
                      );
                    }
                  }}
                >
                  <Check className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 w-6 p-0 text-zinc-400 hover:text-zinc-300"
                  onClick={() => setIsEditingDates(false)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <span className="flex items-center gap-1.5 text-zinc-200">
                {formatMonthDayFromUtcMs(miniGame.startsAt)} -{" "}
                {formatDateShortFromUtcMs(miniGame.endsAt)}
                {(miniGame.status === "draft" || miniGame.status === "active") && (
                  <button
                    onClick={() => {
                      setEditStartsAt(formatDateOnlyFromUtcMs(miniGame.startsAt));
                      setEditEndsAt(formatDateOnlyFromUtcMs(miniGame.endsAt));
                      setIsEditingDates(true);
                    }}
                    className="text-zinc-500 hover:text-zinc-300"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Users className="h-4 w-4 text-zinc-500" />
            <span className="text-zinc-400">Participants:</span>
            <span className="text-zinc-200">{miniGame.participants.length}</span>
          </div>
          {config && (
            <div className="flex items-center gap-2 text-sm">
              <Trophy className="h-4 w-4 text-zinc-500" />
              <span className="text-zinc-400">Config:</span>
              <span className="text-zinc-200">
                {miniGame.type === "partner_week" &&
                  `${config.bonusPercentage ?? 10}% of partner points`}
                {miniGame.type === "hunt_week" &&
                  `+${config.catchBonus ?? 75} catch / -${config.caughtPenalty ?? 25} caught`}
                {miniGame.type === "pr_week" && `+${config.prBonus ?? 100} for PR`}
              </span>
            </div>
          )}
        </div>
      </div>

      {miniGame.status === "completed" && (
        <div className="flex justify-end">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                disabled={isRevokingAwards}
              >
                {isRevokingAwards ? (
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <X className="mr-1 h-3 w-3" />
                )}
                Revoke Awards
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="border-zinc-800 bg-zinc-900">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-zinc-100">
                  Revoke Mini-Game Awards?
                </AlertDialogTitle>
                <AlertDialogDescription className="text-zinc-400">
                  This will remove all bonus activities created by &quot;{miniGame.name}&quot;,
                  reverse those points, and move the game back to active so you can
                  run the awards again.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700">
                  Keep Awards
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleRevokeAwards}
                  className="bg-red-500 text-white hover:bg-red-600"
                >
                  Revoke Awards
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}

      {/* Participants Table */}
      {miniGame.participants.length > 0 ? (
        <div className="rounded border border-zinc-800 bg-zinc-900">
          <div className="border-b border-zinc-800 px-3 py-2">
            <span className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              Participants
            </span>
          </div>

          <div className="max-h-[70dvh] overflow-auto">
            <table className="w-full min-w-[1080px] text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-800">
                  <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">#</th>
                  <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Participant</th>
                  <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 text-right font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Start Pts</th>
                  <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 text-right font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">End Pts</th>
                  {miniGame.type === "partner_week" && (
                    <>
                      <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Partner</th>
                      <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 text-right font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Partner Pts</th>
                    </>
                  )}
                  {miniGame.type === "hunt_week" && (
                    <>
                      <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Prey</th>
                      <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Hunter</th>
                      <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 text-center font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Caught Prey</th>
                      <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 text-center font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Was Caught</th>
                    </>
                  )}
                  {miniGame.type === "pr_week" && (
                    <>
                      <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 text-right font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Starting PR</th>
                      <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 text-right font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Week Max</th>
                    </>
                  )}
                  <th className="sticky top-0 z-10 bg-zinc-900/95 px-3 py-2 text-right font-medium uppercase tracking-wider text-zinc-500 backdrop-blur">Bonus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {miniGame.participants.map((participant: MiniGameParticipant) => {
                  const initialState = participant.initialState;
                  const previewOutcome =
                    miniGame.status === "active"
                      ? endPreview?.outcomes.find(
                          (row) =>
                            row.user?.id === participant.user?.id ||
                            row.user?.username === participant.user?.username
                        )
                      : undefined;
                  const outcome = participant.outcome ?? previewOutcome;
                  const bonusPoints =
                    participant.bonusPoints ?? previewOutcome?.bonusPoints;
                  const endingPoints =
                    participant.finalState?.points ??
                    (miniGame.status === "active"
                      ? (participant.currentPoints ?? initialState?.points ?? 0) +
                        (bonusPoints ?? 0)
                      : participant.currentPoints ?? initialState?.points ?? 0);

                  return (
                    <tr key={participant.id} className="align-middle">
                      <td className="px-3 py-2 font-mono text-zinc-500">
                        {initialState?.rank ?? "-"}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-800">
                            {participant.user?.avatarUrl ? (
                              <img
                                src={participant.user.avatarUrl}
                                alt=""
                                className="h-6 w-6 rounded-full object-cover"
                              />
                            ) : (
                              <User className="h-3 w-3 text-zinc-500" />
                            )}
                          </div>
                          <span className="truncate text-sm text-zinc-200">
                            {participant.user?.name || participant.user?.username}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-zinc-400">
                        {formatPoints(initialState?.points)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-zinc-300">
                        {formatPoints(endingPoints)}
                      </td>
                      {miniGame.type === "partner_week" && (
                        <>
                          <td className="px-3 py-2">
                            {participant.partnerUser ? (
                              <div className="flex items-center gap-2">
                                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-800">
                                  {participant.partnerUser.avatarUrl ? (
                                    <img
                                      src={participant.partnerUser.avatarUrl}
                                      alt=""
                                      className="h-6 w-6 rounded-full object-cover"
                                    />
                                  ) : (
                                    <User className="h-3 w-3 text-zinc-500" />
                                  )}
                                </div>
                                <span className="truncate text-sm text-zinc-400">
                                  {participant.partnerUser.name ||
                                    participant.partnerUser.username}
                                </span>
                              </div>
                            ) : (
                              <span className="text-zinc-500">-</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-zinc-300">
                            {outcome?.partnerWeekPoints !== undefined
                              ? formatPoints(outcome.partnerWeekPoints)
                              : "-"}
                          </td>
                        </>
                      )}
                      {miniGame.type === "hunt_week" && (
                        <>
                          <td className="px-3 py-2">
                            {participant.preyUser ? (
                              <div className="flex items-center gap-1">
                                <div className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-800">
                                  {participant.preyUser.avatarUrl ? (
                                    <img
                                      src={participant.preyUser.avatarUrl}
                                      alt=""
                                      className="h-5 w-5 rounded-full object-cover"
                                    />
                                  ) : (
                                    <User className="h-2.5 w-2.5 text-zinc-500" />
                                  )}
                                </div>
                                <span className="truncate text-zinc-400">
                                  {participant.preyUser.name || participant.preyUser.username}
                                </span>
                              </div>
                            ) : (
                              <span className="text-zinc-500">None (1st)</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {participant.hunterUser ? (
                              <div className="flex items-center gap-1">
                                <div className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-800">
                                  {participant.hunterUser.avatarUrl ? (
                                    <img
                                      src={participant.hunterUser.avatarUrl}
                                      alt=""
                                      className="h-5 w-5 rounded-full object-cover"
                                    />
                                  ) : (
                                    <User className="h-2.5 w-2.5 text-zinc-500" />
                                  )}
                                </div>
                                <span className="truncate text-zinc-400">
                                  {participant.hunterUser.name || participant.hunterUser.username}
                                </span>
                              </div>
                            ) : (
                              <span className="text-zinc-500">None (last)</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {outcome?.caughtPrey !== undefined ? (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]",
                                  outcome.caughtPrey
                                    ? "bg-emerald-500/20 text-emerald-400"
                                    : "bg-zinc-800 text-zinc-500"
                                )}
                              >
                                {outcome.caughtPrey ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                                {outcome.caughtPrey ? "Yes" : "No"}
                              </span>
                            ) : (
                              <span className="text-zinc-500">-</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {outcome?.wasCaught !== undefined ? (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]",
                                  outcome.wasCaught
                                    ? "bg-red-500/20 text-red-400"
                                    : "bg-zinc-800 text-zinc-500"
                                )}
                              >
                                {outcome.wasCaught ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                                {outcome.wasCaught ? "Yes" : "No"}
                              </span>
                            ) : (
                              <span className="text-zinc-500">-</span>
                            )}
                          </td>
                        </>
                      )}
                      {miniGame.type === "pr_week" && (
                        <>
                          <td className="px-3 py-2 text-right font-mono text-zinc-400">
                            {formatPoints(initialState?.dailyPr)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {outcome?.weekMaxPoints !== undefined ? (
                              <span
                                className={cn(
                                  outcome.hitPr ? "text-emerald-400" : "text-zinc-400"
                                )}
                              >
                                {formatPoints(outcome.weekMaxPoints)}
                                {outcome.hitPr && " PR!"}
                              </span>
                            ) : (
                              <span className="text-zinc-500">-</span>
                            )}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-2 text-right font-mono">
                        {bonusPoints !== undefined && bonusPoints !== null ? (
                          <span
                            className={cn(
                              "font-medium",
                              bonusPoints > 0
                                ? "text-emerald-400"
                                : bonusPoints < 0
                                  ? "text-red-400"
                                  : "text-zinc-500"
                            )}
                          >
                            {bonusPoints > 0 ? "+" : ""}
                            {formatPoints(bonusPoints)}
                          </span>
                        ) : (
                          <span className="text-zinc-500">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Summary Footer */}
          {miniGame.status === "completed" && (
            <div className="border-t border-zinc-800 px-3 py-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-500">Total Bonus Points Awarded</span>
                <span className="font-mono font-medium text-emerald-400">
                  {miniGame.participants.reduce(
                    (sum: number, p: MiniGameParticipant) => sum + (p.bonusPoints ?? 0),
                    0
                  )}
                </span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded border border-zinc-800 bg-zinc-900 p-8 text-center">
          <Users className="mx-auto h-8 w-8 text-zinc-600" />
          <div className="mt-2 text-sm text-zinc-400">No participants yet</div>
          <div className="mt-1 text-xs text-zinc-500">
            {miniGame.status === "draft"
              ? "Participants will be assigned when you start the game"
              : "No participants were assigned to this game"}
          </div>
        </div>
      )}
    </div>
  );
}
