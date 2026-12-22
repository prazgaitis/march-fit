import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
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
    <div className="min-h-dvh bg-black text-white">
      <SiteHeader user={user} />
      <main className="mx-auto max-w-6xl space-y-16 px-5 pb-20 pt-8 sm:pt-12">
        {open.length > 0 && (
          <section>
            <h1 className="mb-6 text-4xl font-black uppercase leading-none tracking-tight sm:text-5xl">
              Open to join
            </h1>
            {open.map((challenge) => (
              <div
                key={challenge.id}
                className="flex flex-col gap-6 border-t border-zinc-800 py-8 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <h2 className="text-2xl font-bold sm:text-3xl">{challenge.name}</h2>
                  <p className="mt-1 text-zinc-400">
                    {formatDateRange(challenge.startDate, challenge.endDate)}.{" "}
                    {phaseLabel(getChallengePhase(challenge, today))}.
                  </p>
                </div>
                <Link href={`/challenges/${challenge.id}`} className={primaryPill}>
                  See details
                </Link>
              </div>
            ))}
          </section>
        )}

        <ChallengeRows
          title="Yours"
          challenges={joined}
          today={today}
          hrefFor={(id) => `/challenges/${id}/dashboard`}
          empty="You haven’t joined a challenge yet."
        />
        {past.length > 0 && (
          <ChallengeRows
            title="Finished"
            challenges={past}
            today={today}
            hrefFor={(id) => `/challenges/${id}`}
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
}: {
  title: string;
  challenges: ListedChallenge[];
  today: string;
  hrefFor: (id: string) => string;
  empty?: string;
}) {
  return (
    <section>
      <h2 className="mb-4 text-2xl font-black uppercase tracking-tight">{title}</h2>
      {challenges.length === 0 ? (
        <p className="text-zinc-400">{empty}</p>
      ) : (
        <ul>
          {challenges.map((challenge) => (
            <li key={challenge.id} className="border-t border-zinc-800">
              <Link
                href={hrefFor(challenge.id)}
                className="-mx-3 grid gap-x-6 rounded-lg px-3 py-4 transition-colors hover:bg-zinc-900 sm:grid-cols-[1fr_auto_8rem] sm:items-baseline"
              >
                <span className="text-lg font-semibold">{challenge.name}</span>
                <span className="text-zinc-400">
                  {formatDateRange(challenge.startDate, challenge.endDate)}
                </span>
                <span className="text-zinc-400 sm:text-right">
                  {phaseLabel(getChallengePhase(challenge, today))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
