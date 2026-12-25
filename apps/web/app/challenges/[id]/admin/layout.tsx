import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import { dateOnlyToUtcMs, formatDateShortFromDateOnly } from "@/lib/date-only";
import { ArrowLeft } from "lucide-react";

import { requireAuth } from "@/lib/auth";
import { AdminNavigation, type AdminNavigationGroup } from "@/components/admin/admin-navigation";
import { fetchAuthQuery } from "@/lib/server-auth";

interface ChallengeAdminLayoutProps {
  children: ReactNode;
  params: Promise<{ id: string }>;
}

export default async function ChallengeAdminLayout({
  children,
  params,
}: ChallengeAdminLayoutProps) {
  const { id } = await params;
  const user = await requireAuth();

  const challenge = await fetchAuthQuery(api.queries.challenges.getById, {
    challengeId: id as Id<"challenges">,
  });

  if (!challenge) {
    notFound();
  }

  // Check if user can manage this challenge
  const adminStatus = await fetchAuthQuery<{ isAdmin: boolean; reason: "global_admin" | "creator" | "challenge_admin" | null }>(api.queries.participations.isUserChallengeAdmin, {
    challengeId: id as Id<"challenges">,
  });

  if (!adminStatus.isAdmin) {
    redirect(`/challenges/${challenge._id}`);
  }

  const participantCount = await fetchAuthQuery(api.queries.participations.getCount, {
    challengeId: id as Id<"challenges">,
  });

  const base = `/challenges/${challenge._id}/admin`;

  const navGroups: AdminNavigationGroup[] = [
    {
      label: "Activity",
      items: [
        { href: base, label: "Overview", segment: "(overview)" },
        { href: `${base}/algofeed`, label: "Feed", segment: "algofeed" },
        { href: `${base}/flagged-activities`, label: "Flagged", segment: "flagged-activities" },
        { href: `${base}/log-activity`, label: "Log", segment: "log-activity" },
      ],
    },
    {
      label: "Scoring",
      items: [
        { href: `${base}/activity-types`, label: "Types", segment: "activity-types" },
        { href: `${base}/categories`, label: "Categories", segment: "categories" },
        { href: `${base}/category-leaders`, label: "Leaders", segment: "category-leaders" },
        { href: `${base}/achievements`, label: "Achievements", segment: "achievements" },
        { href: `${base}/integrations`, label: "Integrations", segment: "integrations" },
      ],
    },
    {
      label: "Engage",
      items: [
        { href: `${base}/mini-games`, label: "Mini Games", segment: "mini-games" },
        { href: `${base}/forum`, label: "Forum", segment: "forum" },
        { href: `${base}/badges`, label: "Badges", segment: "badges" },
        { href: `${base}/wrapped`, label: "Wrapped", segment: "wrapped" },
      ],
    },
    {
      label: "Manage",
      items: [
        { href: `${base}/participants`, label: "People", segment: "participants" },
        { href: `${base}/payments`, label: "Payments", segment: "payments" },
        { href: `${base}/emails`, label: "Emails", segment: "emails" },
        { href: `${base}/feedback`, label: "Feedback", segment: "feedback" },
        { href: `${base}/winners`, label: "Winners", segment: "winners" },
        { href: `${base}/exports`, label: "Exports", segment: "exports" },
        { href: `${base}/settings`, label: "Settings", segment: "settings" },
      ],
    },
  ];

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      {/* Dense Header Bar */}
      <header className="flex-shrink-0 border-b border-zinc-800 bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
          {/* Left: Back + Challenge Name */}
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={`/challenges/${challenge._id}/dashboard`}
              className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>Dashboard</span>
            </Link>
            <div className="h-4 w-px flex-shrink-0 bg-zinc-700" />
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-primary">
                ADMIN
              </span>
              <span className="truncate text-sm font-semibold text-white">
                {challenge.name}
              </span>
            </div>
          </div>

          {/* Right: Quick Stats */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 whitespace-nowrap text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-500">Participants</span>
              <span className="font-mono font-medium text-emerald-400">
                {participantCount}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-500">Period</span>
              <span className="font-mono text-zinc-300">
                {formatDateShortFromDateOnly(challenge.startDate)} - {formatDateShortFromDateOnly(challenge.endDate)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-500">Status</span>
              {Date.now() >= dateOnlyToUtcMs(challenge.startDate) && Date.now() <= dateOnlyToUtcMs(challenge.endDate) ? (
                <span className="font-mono font-medium text-emerald-400">ACTIVE</span>
              ) : Date.now() < dateOnlyToUtcMs(challenge.startDate) ? (
                <span className="font-mono font-medium text-amber-400">PENDING</span>
              ) : (
                <span className="font-mono font-medium text-zinc-500">ENDED</span>
              )}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="border-t border-zinc-800/50 px-3">
          <AdminNavigation groups={navGroups} />
        </div>
      </header>

      {/* Main Content - Scrollable */}
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="h-full p-3">
          {children}
        </div>
      </main>

      {/* Status Bar */}
      <footer className="flex-shrink-0 border-t border-zinc-800 bg-zinc-900 px-3 py-1">
        <div className="flex flex-wrap items-center justify-between gap-x-4 text-[10px] text-zinc-500">
          <span>Challenge ID: {challenge._id}</span>
          <span>Admin: {user.email}</span>
        </div>
      </footer>
    </div>
  );
}
