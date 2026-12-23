import { redirect } from "next/navigation";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { getCurrentUser } from "@/lib/auth";
import { fetchAuthQuery, isAuthenticated } from "@/lib/server-auth";
import { type ChallengeSummary } from "@/components/dashboard/challenge-realtime-context";
import { DashboardShell } from "./dashboard-shell";
import { memberStats } from "@/lib/challenge-stats";
import { dateOnlyToUtcMs } from "@/lib/date-only";

const DAY_IN_MS = 1000 * 60 * 60 * 24;

interface DashboardLayoutProps {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}

export default async function DashboardLayout({
  children,
  params,
}: DashboardLayoutProps) {
  const [user, { id }] = await Promise.all([getCurrentUser(), params]);

  if (!user) {
    const authenticated = await isAuthenticated();
    if (authenticated) {
      redirect(`/challenges/${id}`);
    }
    redirect(`/sign-in?redirect_url=/challenges/${id}/dashboard`);
  }

  const challengeId = id as Id<"challenges">;

  const [challenge, participation, dashboardSummary] = await Promise.all([
    fetchAuthQuery(api.queries.challenges.getById, { challengeId }),
    fetchAuthQuery(api.queries.participations.getByUserAndChallenge, {
      userId: user._id,
      challengeId,
    }),
    fetchAuthQuery(api.queries.challenges.getDashboardSummary, { challengeId }),
  ]);

  // Not a member, or no such challenge. The join page tells them which.
  if (!challenge) redirect(`/challenges/${id}`);

  const canAccess =
    user.role === "admin" ||
    challenge.creatorId === user._id ||
    Boolean(participation);

  if (!canAccess) {
    redirect(`/challenges/${id}`);
  }

  const now = Date.now();
  const daysRemaining = Math.max(
    0,
    Math.ceil((dateOnlyToUtcMs(challenge.endDate) - now) / DAY_IN_MS),
  );

  const initialSummary: ChallengeSummary = {
    stats: {
      ...memberStats(dashboardSummary.pointTotals, participation),
      daysRemaining,
    },
    latestActivityId: dashboardSummary.latestActivityId,
    timestamp: "",
  };

  return (
    <DashboardShell
      challenge={{
        id: challenge._id,
        name: challenge.name,
        startDate: challenge.startDate,
        endDate: challenge.endDate,
      }}
      currentUserId={user._id}
      currentUser={user}
      initialSummary={initialSummary}
    >
      {children}
    </DashboardShell>
  );
}
