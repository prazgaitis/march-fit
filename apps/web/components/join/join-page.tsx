import "server-only";

import { headers } from "next/headers";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import { notFound, redirect } from "next/navigation";
import { ChevronDown, Sparkles } from "lucide-react";
import { api } from "@repo/backend";
import type { Doc, Id } from "@repo/backend/_generated/dataModel";

import { RibbonMark } from "@/components/brand/ribbon-mark";
import { WinnersBanner, type Winner } from "@/components/challenges/winners-banner";
import { WelcomeVideo } from "@/components/challenges/welcome-video";
import { PointsCalculator } from "@/components/site/points-calculator";
import { SiteHeader } from "@/components/site/site-header";
import { UserAvatar } from "@/components/user-avatar";
import { getCurrentUser } from "@/lib/auth";
import { getChallengePhase, phaseLabel } from "@/lib/challenge-phase";
import { getConvexClient } from "@/lib/convex-server";
import { formatDateRange } from "@/lib/date-only";
import { describeScoring, formatPrice, getCalculatorActivities } from "@/lib/scoring-copy";
import { getFeaturedChallenge, serverToday } from "@/lib/site-data";
import { JoinPanel, type JoinState } from "./join-panel";

const PEOPLE_SHOWN = 8;

type ChallengeWithCount = {
  id: string;
  startDate: string;
  endDate: string;
  participantCount: number;
};

interface Person {
  id: string;
  name?: string;
  username: string;
  avatarUrl?: string;
}

interface JoinPageProps {
  challengeId: string;
  returnPath: string;
  invite?: { code: string; inviterName: string };
}

/** The one place to join a challenge, reached directly or from an invite link. */
export async function JoinPage({ challengeId: rawId, returnPath, invite }: JoinPageProps) {
  const convex = getConvexClient();
  const challengeId = rawId as Id<"challenges">;

  const [user, challenge]: [
    Doc<"users"> | null,
    (Doc<"challenges"> & ChallengeWithCount) | null,
  ] = await Promise.all([
    getCurrentUser(),
    convex.query(api.queries.challenges.getByIdWithCount, { challengeId: rawId }),
  ]);
  if (!challenge) {
    Sentry.captureMessage("Challenge not found: possible broken link", {
      level: "warning",
      extra: { challengeId: rawId, referer: (await headers()).get("referer") ?? "none" },
    });
    notFound();
  }

  const [participation, paymentInfo, activities, people]: [
    Doc<"userChallenges"> | null,
    { requiresPayment: boolean; priceInCents: number; currency: string; allowCustomAmount: boolean },
    Doc<"activityTypes">[],
    Person[],
  ] = await Promise.all([
    user
      ? convex.query(api.queries.participations.getByUserAndChallenge, {
          userId: user._id,
          challengeId,
        })
      : null,
    convex.query(api.queries.paymentConfig.getPublicPaymentInfo, { challengeId }),
    convex.query(api.queries.activityTypes.getByChallengeId, { challengeId }),
    convex.query(api.queries.participations.getRecent, { challengeId, limit: PEOPLE_SHOWN }),
  ]);

  const price = paymentInfo.requiresPayment
    ? {
        cents: paymentInfo.priceInCents,
        currency: paymentInfo.currency,
        isMinimum: paymentInfo.allowCustomAmount,
      }
    : null;

  const today = serverToday();
  const phase = getChallengePhase(challenge, today);
  const hasEnded = phase.status === "ended";
  const owesPayment = Boolean(participation && price && participation.paymentStatus !== "paid");

  // Members have no use for a sales page. Unpaid ones can still see an old challenge.
  if (participation && (!owesPayment || hasEnded)) {
    redirect(`/challenges/${challenge.id}/dashboard`);
  }

  const canManage = user && (user.role === "admin" || challenge.creatorId === user._id);

  let state: JoinState = "can-join";
  if (hasEnded) state = "ended";
  else if (owesPayment) state = "owes-payment";
  else if (challenge.visibility === "private" && !invite) state = "invite-only";
  else if (!user) state = "signed-out";

  const [next, winners] = hasEnded
    ? await Promise.all([getFeaturedChallenge().catch(() => null), getWinners()])
    : [null, []];

  async function getWinners(): Promise<Winner[]> {
    if (!challenge?.winners?.length) return [];
    const leaderboard: Array<{ user: Person; totalPoints: number }> = await convex.query(
      api.queries.participations.getFullLeaderboard,
      {
        challengeId,
      },
    );
    return challenge.winners.map((winner) => {
      const entry = leaderboard.find((e) => e.user.id === winner.userId);
      return {
        ...winner,
        user: entry
          ? {
              ...entry.user,
              name: entry.user.name ?? null,
              avatarUrl: entry.user.avatarUrl ?? null,
            }
          : undefined,
        totalPoints: entry?.totalPoints,
      };
    });
  }

  const calculator = getCalculatorActivities(activities);
  const scored = activities.flatMap((activity) => {
    const scoring = describeScoring(activity);
    return scoring ? [{ id: activity._id, name: activity.name, scoring }] : [];
  });
  const morePeople = challenge.participantCount - people.length;

  return (
    <div className="relative min-h-dvh overflow-x-clip bg-[#141A27] pb-32 text-[#F7F4F0] lg:pb-20">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[440px] bg-[radial-gradient(ellipse_55%_45%_at_35%_-10%,rgba(216,137,162,0.12),transparent_70%),radial-gradient(ellipse_50%_45%_at_70%_-5%,rgba(236,208,120,0.08),transparent_70%)]"
      />

      <SiteHeader user={user} returnPath={returnPath} />

      <main className="relative mx-auto max-w-5xl px-5 pt-8 sm:pt-12">
        <div className="grid gap-8 lg:grid-cols-[1fr_340px] lg:items-start lg:gap-10">
          {/* Left column: challenge overview, ribbon countdown banner, video, scoring, roster */}
          <div className="min-w-0 space-y-8">
            <div>
              {invite && (
                <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#D889A2]/25 bg-[#D889A2]/12 px-3 py-1 text-xs font-medium text-[#D889A2]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{invite.inviterName} invited you</span>
                </div>
              )}

              <h1 className="font-display text-balance text-3xl tracking-[-0.02em] text-[#F7F4F0] sm:text-5xl">
                {challenge.name}
              </h1>

              {challenge.description && (
                <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#9BA7BE] sm:text-lg">
                  {challenge.description}
                </p>
              )}
            </div>

            {/* Editorial ribbon countdown card */}
            <div className="flex items-center gap-5 rounded-2xl border border-[#F7F4F0]/10 bg-[#192030] p-5 shadow-[inset_0_1px_0_rgba(247,244,240,0.06)] sm:gap-6 sm:p-6">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-[#F7F4F0]/10 bg-[#141A27] p-2.5 sm:h-20 sm:w-20">
                <RibbonMark mode="clasp" className="h-full w-full" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#ECD078]">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      phase.status === "active"
                        ? "bg-emerald-400"
                        : phase.status === "upcoming"
                          ? "bg-[#ECD078]"
                          : "bg-[#9BA7BE]"
                    }`}
                  />
                  <span>{phaseLabel(phase)}</span>
                </div>
                <p className="mt-1 font-display text-xl text-[#F7F4F0] sm:text-2xl">
                  {formatDateRange(challenge.startDate, challenge.endDate)}
                </p>
                <div className="mt-3 flex h-1 w-28 overflow-hidden rounded-full">
                  <span className="h-full w-1/2 bg-[#D889A2]" />
                  <span className="h-full w-1/2 bg-[#ECD078]" />
                </div>
              </div>
            </div>

            {/* Mobile-only compact summary strip with balanced 2-row grid */}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-2xl border border-[#F7F4F0]/10 bg-[#192030] p-4 text-sm lg:hidden">
              <div className="col-span-2 border-b border-[#F7F4F0]/[0.08] pb-3">
                <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9BA7BE]">
                  Dates
                </dt>
                <dd className="mt-1 font-medium text-[#F7F4F0]">
                  {formatDateRange(challenge.startDate, challenge.endDate)}
                </dd>
              </div>
              {!hasEnded && (
                <div>
                  <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9BA7BE]">
                    Entry
                  </dt>
                  <dd className="mt-1 font-mono font-medium text-[#F7F4F0]">
                    {price
                      ? `${price.isMinimum ? "From " : ""}${formatPrice(price.cents, price.currency)}`
                      : "Free"}
                  </dd>
                </div>
              )}
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#9BA7BE]">
                  {hasEnded ? "Played" : "Joined"}
                </dt>
                <dd className="mt-1 font-mono font-medium text-[#F7F4F0] tabular-nums">
                  {challenge.participantCount === 1
                    ? "1 person"
                    : `${challenge.participantCount} people`}
                </dd>
              </div>
            </dl>

            {winners.length > 0 && <WinnersBanner winners={winners} />}

            {(challenge.welcomeVideoUrl || challenge.welcomeMessage) && !hasEnded && (
              <section className="space-y-4 rounded-2xl border border-[#F7F4F0]/10 bg-[#192030] p-5 sm:p-6">
                {challenge.welcomeVideoUrl && (
                  <WelcomeVideo
                    url={challenge.welcomeVideoUrl}
                    title={`Welcome to ${challenge.name}`}
                  />
                )}
                {challenge.welcomeMessage && (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#F7F4F0]/85 sm:text-base">
                    {challenge.welcomeMessage}
                  </p>
                )}
              </section>
            )}

            {scored.length > 0 && !hasEnded && (
              <section className="rounded-2xl border border-[#F7F4F0]/10 bg-[#192030] p-6 sm:p-7">
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#D889A2]">
                  Scoring
                </p>
                <h2 className="mt-1.5 font-display text-xl text-[#F7F4F0] sm:text-2xl">
                  How points work
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#9BA7BE]">
                  Score {challenge.streakMinPoints} points in a day to keep your streak alive. The
                  longer it runs, the bigger each day’s bonus.
                </p>

                <div className="mt-6">
                  <PointsCalculator activities={calculator} />
                </div>

                <details className="group mt-7 border-t border-[#F7F4F0]/[0.08] pt-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-[#F7F4F0]/85 transition-colors hover:text-white">
                    <span>All {scored.length} ways to score</span>
                    <ChevronDown className="h-4 w-4 text-[#9BA7BE] transition-transform group-open:rotate-180" />
                  </summary>
                  <ul className="mt-4 gap-x-10 sm:columns-2">
                    {scored.map((activity) => (
                      <li
                        key={activity.id}
                        className="flex break-inside-avoid items-baseline justify-between gap-4 border-b border-[#F7F4F0]/[0.07] py-2.5 text-sm"
                      >
                        <span className="text-[#F7F4F0]/90">{activity.name}</span>
                        <span className="shrink-0 text-right font-mono text-xs text-[#9BA7BE] tabular-nums">
                          {activity.scoring}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </section>
            )}

            {people.length > 0 && !hasEnded && (
              <section className="rounded-2xl border border-[#F7F4F0]/10 bg-[#192030] p-6 sm:p-7">
                <div className="flex items-baseline justify-between gap-4">
                  <div>
                    <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#D889A2]">
                      Roster
                    </p>
                    <h2 className="mt-1 font-display text-xl text-[#F7F4F0]">Who’s in</h2>
                  </div>
                  <span className="font-mono text-xs text-[#9BA7BE] tabular-nums">
                    {challenge.participantCount}{" "}
                    {challenge.participantCount === 1 ? "player" : "players"}
                  </span>
                </div>

                <ul className="mt-5 grid gap-x-6 gap-y-3.5 sm:grid-cols-2">
                  {people.map((person) => (
                    <li key={person.id} className="flex items-center gap-3 py-0.5">
                      <UserAvatar
                        user={{
                          ...person,
                          name: person.name ?? null,
                          avatarUrl: person.avatarUrl ?? null,
                        }}
                        size="sm"
                        disableLink
                      />
                      <span className="truncate text-sm font-medium text-[#F7F4F0]/90">
                        {person.name ?? person.username}
                      </span>
                    </li>
                  ))}
                </ul>

                {morePeople > 0 && (
                  <p className="mt-4 text-xs text-[#9BA7BE]">And {morePeople} more already in.</p>
                )}
              </section>
            )}
          </div>

          {/* Right column: sticky registration card (desktop) + fixed CTA bar (mobile) */}
          <aside className="lg:sticky lg:top-24">
            <div className="hidden rounded-2xl border border-[#F7F4F0]/10 bg-[#192030] p-6 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(247,244,240,0.06)] lg:block">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#9BA7BE]">
                {hasEnded ? "Summary" : "Registration"}
              </p>

              <dl className="mt-4 divide-y divide-[#F7F4F0]/[0.08] text-sm">
                <div className="flex items-baseline justify-between gap-4 py-3 first:pt-0">
                  <dt className="text-[#9BA7BE]">Dates</dt>
                  <dd className="text-right font-medium text-[#F7F4F0]">
                    {formatDateRange(challenge.startDate, challenge.endDate)}
                  </dd>
                </div>
                {!hasEnded && (
                  <div className="flex items-baseline justify-between gap-4 py-3">
                    <dt className="text-[#9BA7BE]">Entry</dt>
                    <dd className="text-right font-mono font-medium text-[#F7F4F0]">
                      {price
                        ? `${price.isMinimum ? "From " : ""}${formatPrice(price.cents, price.currency)}`
                        : "Free"}
                    </dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-4 py-3 last:pb-0">
                  <dt className="text-[#9BA7BE]">{hasEnded ? "Played" : "Joined"}</dt>
                  <dd className="text-right font-mono font-medium text-[#F7F4F0] tabular-nums">
                    {challenge.participantCount === 1
                      ? "1 person"
                      : `${challenge.participantCount} people`}
                  </dd>
                </div>
              </dl>

              {state === "owes-payment" && (
                <p className="mt-5 rounded-xl border border-[#ECD078]/25 bg-[#ECD078]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#ECD078]">
                  Your spot is saved, but you can’t log workouts until you complete payment.
                </p>
              )}

              <div className="mt-6">
                <JoinPanel
                  challengeId={challenge.id}
                  state={state}
                  price={price}
                  returnPath={returnPath}
                  inviteCode={invite?.code}
                  next={next}
                />
              </div>

              {canManage && (
                <div className="mt-5 flex items-center justify-between border-t border-[#F7F4F0]/[0.08] pt-4 text-xs text-[#9BA7BE]">
                  <span>Organizer</span>
                  <div className="flex items-center gap-3">
                    <Link
                      href={`/challenges/${challenge.id}/dashboard`}
                      className="font-medium text-[#F7F4F0] transition-colors hover:text-[#ECD078]"
                    >
                      Dashboard
                    </Link>
                    <Link
                      href={`/challenges/${challenge.id}/admin`}
                      className="font-medium text-[#F7F4F0] transition-colors hover:text-[#ECD078]"
                    >
                      Manage
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Mobile fixed CTA bar */}
            <div className="lg:hidden">
              <JoinPanel
                challengeId={challenge.id}
                state={state}
                price={price}
                returnPath={returnPath}
                inviteCode={invite?.code}
                next={next}
              />
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
