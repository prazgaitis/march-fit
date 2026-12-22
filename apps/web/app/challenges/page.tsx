import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, ChevronRight } from "lucide-react";
import { api } from "@repo/backend";
import type { Doc } from "@repo/backend/_generated/dataModel";

import { primaryPill } from "@/components/site/pill";
import { SiteHeader } from "@/components/site/site-header";
import { getCurrentUser } from "@/lib/auth";
import { authHref } from "@/lib/auth-links";
import { getChallengePhase, phaseLabel } from "@/lib/challenge-phase";
import { getConvexClient } from "@/lib/convex-server";
import { formatDateRange, toDateOnly } from "@/lib/date-only";
import { serverToday } from "@/lib/site-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your challenges" };

interface ListedChallenge {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
}

export default async function ChallengesPage() {
  const user = await getCurrentUser();
  if (!user) redirect(authHref("/sign-in", "/challenges"));

  const convex = getConvexClient();
  const [joinedDocs, listed]: [Doc<"challenges">[], ListedChallenge[]] = await Promise.all([
    convex.query(api.queries.participations.getUserChallenges, { userId: user._id }),
    convex.query(api.queries.challenges.listPublic, { limit: 20 }),
  ]);

  const today = serverToday();
  const joined = joinedDocs.map((c) => ({
    id: c._id as string,
    name: c.name,
    startDate: toDateOnly(c.startDate),
    endDate: toDateOnly(c.endDate),
  }));
  const joinedIds = new Set(joined.map((c) => c.id));
  const others = listed.filter((c) => !joinedIds.has(c.id));
  const open = others.filter((c) => c.endDate >= today).reverse();
  const past = others.filter((c) => c.endDate < today);

  return (
    <div className="min-h-dvh bg-[#141A27] text-[#F7F4F0]">
      <SiteHeader user={user} />
      <main className="mx-auto max-w-5xl space-y-10 px-5 pb-20 pt-8 sm:pt-12">
        <div>
          <h1 className="font-display text-3xl tracking-[-0.02em] text-[#F7F4F0]">Challenges</h1>
          <p className="mt-1.5 text-sm text-[#9BA7BE]">
            Jump into an active challenge or browse past years.
          </p>
        </div>

        {open.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#9BA7BE]">
              Open to join
            </h2>
            <div className="space-y-3">
              {open.map((challenge) => {
                const phase = getChallengePhase(challenge, today);
                const dot =
                  phase.status === "active"
                    ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
                    : "bg-[#ECD078] shadow-[0_0_8px_rgba(236,208,120,0.75)]";
                return (
                  <div
                    key={challenge.id}
                    className="flex flex-col gap-5 rounded-2xl border border-[#F7F4F0]/10 bg-[#192030] p-5 shadow-[inset_0_1px_0_rgba(247,244,240,0.06)] sm:flex-row sm:items-center sm:justify-between sm:p-6"
                  >
                    <div>
                      <div className="mb-2 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#ECD078]">
                        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
                        <span>{phaseLabel(phase)}</span>
                      </div>
                      <h3 className="font-display text-xl text-[#F7F4F0]">{challenge.name}</h3>
                      <p className="mt-1 text-sm text-[#9BA7BE]">
                        {formatDateRange(challenge.startDate, challenge.endDate)}
                      </p>
                    </div>
                    <Link href={`/challenges/${challenge.id}`} className={`${primaryPill} shrink-0`}>
                      View challenge
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <ChallengeRows
          title="Your challenges"
          challenges={joined}
          today={today}
          hrefFor={(id) => `/challenges/${id}/dashboard`}
          empty="You haven’t joined a challenge yet."
        />

        {past.length > 0 && (
          <ChallengeRows
            title="Past challenges"
            challenges={past}
            today={today}
            hrefFor={(id) => `/challenges/${id}`}
            muted
          />
        )}
      </main>
    </div>
  );
}

function ChallengeRows({
  title,
  challenges,
  today,
  hrefFor,
  empty,
  muted = false,
}: {
  title: string;
  challenges: ListedChallenge[];
  today: string;
  hrefFor: (id: string) => string;
  empty?: string;
  muted?: boolean;
}) {
  return (
    <section className="space-y-3">
      <h2 className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#9BA7BE]">
        {title}
      </h2>
      {challenges.length === 0 ? (
        <div className="rounded-2xl border border-[#F7F4F0]/[0.08] bg-[#192030]/60 px-5 py-6 text-sm text-[#9BA7BE]">
          {empty}
        </div>
      ) : (
        <ul className="divide-y divide-[#F7F4F0]/[0.07] overflow-hidden rounded-2xl border border-[#F7F4F0]/10 bg-[#192030]">
          {challenges.map((challenge) => {
            const phase = getChallengePhase(challenge, today);
            const dot =
              phase.status === "active"
                ? "bg-emerald-400"
                : phase.status === "upcoming"
                  ? "bg-[#ECD078]"
                  : "bg-[#9BA7BE]/45";

            return (
              <li key={challenge.id}>
                <Link
                  href={hrefFor(challenge.id)}
                  className="group flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-[#F7F4F0]/[0.04]"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
                    <div className="min-w-0">
                      <span
                        className={`block truncate text-sm font-medium sm:text-base ${
                          muted ? "text-[#F7F4F0]/75 group-hover:text-[#F7F4F0]" : "text-[#F7F4F0]"
                        }`}
                      >
                        {challenge.name}
                      </span>
                      <span className="mt-0.5 block text-xs text-[#9BA7BE] sm:hidden">
                        {formatDateRange(challenge.startDate, challenge.endDate)} ·{" "}
                        {phaseLabel(phase)}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-5">
                    <span className="hidden text-xs text-[#9BA7BE] sm:inline">
                      {formatDateRange(challenge.startDate, challenge.endDate)}
                    </span>
                    <span className="hidden w-28 text-right font-mono text-xs text-[#9BA7BE] sm:inline">
                      {phaseLabel(phase)}
                    </span>
                    <ChevronRight className="h-4 w-4 text-[#9BA7BE]/60 transition-transform group-hover:translate-x-0.5 group-hover:text-[#F7F4F0]" />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
