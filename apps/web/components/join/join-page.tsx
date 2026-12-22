import "server-only";

import { headers } from "next/headers";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import { notFound, redirect } from "next/navigation";
import { api } from "@repo/backend";
import type { Doc, Id } from "@repo/backend/_generated/dataModel";

import { CountdownBoard } from "@/components/brand/countdown-board";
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

  const phase = getChallengePhase(challenge, serverToday());
  const hasEnded = phase.status === "ended";
  const owesPayment = Boolean(participation && price && participation.paymentStatus !== "paid");

  // Members have no use for a sales page. Unpaid ones can still see an old challenge.
  if (participation && (!owesPayment || hasEnded)) {
    redirect(`/challenges/${challenge.id}/dashboard`);
  }

  const canManage =
    user && (user.role === "admin" || challenge.creatorId === user._id);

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
    const leaderboard: Array<{ user: Person; totalPoints: number }> = await convex.query(api.queries.participations.getFullLeaderboard, {
      challengeId,
    });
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
    <div className="min-h-dvh bg-black pb-32 text-white lg:pb-0">
      <SiteHeader user={user} returnPath={returnPath} />

      <main>
        <section className="mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-6 sm:pt-12 lg:grid-cols-[1fr_1.15fr] lg:items-center lg:gap-16 lg:py-24">
          <div>
            {invite && (
              <p className="mb-4 text-lg text-zinc-300">
                <span className="font-semibold text-white">{invite.inviterName}</span> invited you
                to join
              </p>
            )}
            <h1 className="text-balance text-5xl font-black uppercase leading-[0.95] tracking-tight sm:text-6xl">
              {challenge.name}
            </h1>
            {challenge.description && (
              <p className="mt-5 max-w-lg text-lg text-zinc-300">{challenge.description}</p>
            )}

            <dl className="my-8 grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-lg">
              <dt className="text-zinc-500">When</dt>
              <dd className="font-semibold">
                {formatDateRange(challenge.startDate, challenge.endDate)}
              </dd>
              {!hasEnded && (
                <>
                  <dt className="text-zinc-500">Cost</dt>
                  <dd className="font-semibold">
                    {price
                      ? `${price.isMinimum ? "From " : ""}${formatPrice(price.cents, price.currency)}`
                      : "Free"}
                  </dd>
                </>
              )}
              <dt className="text-zinc-500">{hasEnded ? "Played" : "Joined"}</dt>
              <dd className="font-semibold">
                {challenge.participantCount === 1
                  ? "1 person"
                  : `${challenge.participantCount} people`}
              </dd>
            </dl>

            {state === "owes-payment" && (
              <p className="mb-6 max-w-md text-lg text-amber-200">
                Your spot is saved, but you can’t log workouts until you’ve paid.
              </p>
            )}

            <JoinPanel
              challengeId={challenge.id}
              state={state}
              price={price}
              returnPath={returnPath}
              inviteCode={invite?.code}
              next={next}
            />

            {canManage && (
              <p className="mt-6 text-sm text-zinc-400">
                You run this challenge.{" "}
                <Link
                  href={`/challenges/${challenge.id}/dashboard`}
                  className="text-white underline underline-offset-4"
                >
                  Open dashboard
                </Link>{" "}
                or{" "}
                <Link
                  href={`/challenges/${challenge.id}/admin`}
                  className="text-white underline underline-offset-4"
                >
                  manage it
                </Link>
                .
              </p>
            )}
          </div>

          <div className="order-first lg:order-none">
            <CountdownBoard
              startDate={challenge.startDate}
              endDate={challenge.endDate}
              today={serverToday()}
            />
            <p className="mt-4 hidden text-zinc-400 lg:block">{phaseNote()}</p>
          </div>
        </section>

        {winners.length > 0 && (
          <section className="mx-auto max-w-6xl px-5 pb-16">
            <WinnersBanner winners={winners} />
          </section>
        )}

        {(challenge.welcomeVideoUrl || challenge.welcomeMessage) && !hasEnded && (
          <section className="mx-auto max-w-4xl space-y-5 px-5 pb-20">
            {challenge.welcomeVideoUrl && (
              <WelcomeVideo
                url={challenge.welcomeVideoUrl}
                title={`Welcome to ${challenge.name}`}
              />
            )}
            {challenge.welcomeMessage && (
              <p className="max-w-2xl whitespace-pre-wrap text-lg text-zinc-300">
                {challenge.welcomeMessage}
              </p>
            )}
          </section>
        )}

        {scored.length > 0 && !hasEnded && (
          <section className="border-y border-zinc-800 bg-zinc-950">
            <div className="mx-auto max-w-6xl px-5 py-16 sm:py-24">
              <h2 className="text-balance text-4xl font-black uppercase leading-none tracking-tight sm:text-5xl">
                How scoring works
              </h2>
              <p className="mb-10 mt-4 max-w-xl text-lg text-zinc-400">
                Score {challenge.streakMinPoints} points in a day to keep your streak going. The
                longer it runs, the bigger each day’s bonus.
              </p>
              <PointsCalculator activities={calculator} />

              <details className="group mt-12">
                <summary className="flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4 hover:text-zinc-300">
                  All {scored.length} ways to score
                </summary>
                <ul className="mt-4 gap-x-16 sm:columns-2">
                  {scored.map((activity) => (
                    <li
                      key={activity.id}
                      className="flex break-inside-avoid items-baseline justify-between gap-4 border-b border-zinc-800 py-3"
                    >
                      <span>{activity.name}</span>
                      <span className="shrink-0 text-right text-zinc-400 tabular-nums">
                        {activity.scoring}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          </section>
        )}

        {people.length > 0 && !hasEnded && (
          <section className="mx-auto max-w-6xl px-5 py-16 sm:py-24">
            <h2 className="text-4xl font-black uppercase leading-none tracking-tight sm:text-5xl">
              Who’s in
            </h2>
            <ul className="mt-8 grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
              {people.map((person) => (
                <li key={person.id} className="flex items-center gap-3">
                  <UserAvatar
                    user={{
                      ...person,
                      name: person.name ?? null,
                      avatarUrl: person.avatarUrl ?? null,
                    }}
                    disableLink
                  />
                  <span className="truncate font-medium">{person.name ?? person.username}</span>
                </li>
              ))}
            </ul>
            {morePeople > 0 && <p className="mt-6 text-zinc-400">And {morePeople} more.</p>}
          </section>
        )}
      </main>
    </div>
  );

  function phaseNote(): string {
    if (phase.status === "upcoming") return `Starts ${formatDateRange(challenge!.startDate, challenge!.endDate).split(" to ")[0]}.`;
    if (phase.status === "active") return `${phaseLabel(phase)}. You can still join.`;
    return "The results are in.";
  }
}
