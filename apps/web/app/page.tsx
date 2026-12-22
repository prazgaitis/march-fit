import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api } from "@repo/backend";
import type { Doc, Id } from "@repo/backend/_generated/dataModel";

import { CountdownBoard } from "@/components/brand/countdown-board";
import { FlipBoard } from "@/components/brand/flip-board";
import { primaryPill } from "@/components/site/pill";
import { PointsCalculator } from "@/components/site/points-calculator";
import { SiteHeader } from "@/components/site/site-header";
import { getCurrentUser } from "@/lib/auth";
import { chooseHomePath } from "@/lib/challenge-phase";
import { getConvexClient } from "@/lib/convex-server";
import { formatDateRange, toDateOnly } from "@/lib/date-only";
import { getCalculatorActivities } from "@/lib/scoring-copy";
import { getToken } from "@/lib/server-auth";
import { getFeaturedChallenge, getHomeContent, serverToday } from "@/lib/site-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "March Fitness",
  description:
    "Thirty days of points, streaks and rivalry with your friends. Log your workouts and climb the leaderboard.",
};

async function getHomePath(userId: Id<"users">): Promise<string> {
  try {
    const [joined, featured] = await Promise.all([
      getConvexClient().query(api.queries.participations.getUserChallenges, {
        userId,
      }),
      getFeaturedChallenge(),
    ]);
    return chooseHomePath(
      (joined as Doc<"challenges">[]).map((c) => ({
        id: c._id,
        startDate: toDateOnly(c.startDate),
        endDate: toDateOnly(c.endDate),
      })),
      featured,
      serverToday(),
    );
  } catch (error) {
    console.error("[home] could not choose a challenge", error);
    return "/challenges";
  }
}

const weeklyGames = [
  {
    name: "Partner Week",
    rule: "First place is paired with last, second with second-last. You earn 10% of whatever your partner scores.",
    points: "+10%",
  },
  {
    name: "Hunt Week",
    rule: "Chase the person one place above you while the person below chases you. Get caught and it costs you 25.",
    points: "+75",
  },
  {
    name: "PR Week",
    rule: "Beat your best single day so far.",
    points: "+100",
  },
];

export default async function Home() {
  // Without a token there's nobody to look up, so go straight to the public page.
  if (await getToken()) {
    const user = await getCurrentUser();
    if (user) redirect(await getHomePath(user._id));
  }

  const { today, featured, pastSeasons } = await getHomeContent();
  const challenge = featured?.challenge;
  const calculator = getCalculatorActivities(featured?.activities ?? []);
  const joinHref = challenge ? `/challenges/${challenge.id}` : "/sign-up";
  const joinLabel = challenge ? `Join ${challenge.name}` : "Create an account";
  const streakPoints = challenge?.streakMinPoints ?? 10;

  return (
    <div className="min-h-dvh bg-black text-white">
      <SiteHeader user={null} />

      <main>
        <section className="mx-auto grid max-w-6xl gap-10 px-5 pb-20 pt-6 sm:pt-12 lg:min-h-[calc(100dvh-5rem)] lg:grid-cols-[1.9fr_1fr] lg:items-center lg:gap-14 lg:pt-0">
          {challenge ? (
            <CountdownBoard
              words={["MARCH  ", "FITNESS"]}
              startDate={challenge.startDate}
              endDate={challenge.endDate}
              today={today}
            />
          ) : (
            <FlipBoard rows={["MARCH  ", "FITNESS"]} label="March Fitness" />
          )}

          <div>
            <h1 className="text-4xl font-black uppercase leading-[0.95] tracking-tight sm:text-5xl lg:text-4xl xl:text-5xl">
              <span className="block">Thirty days.</span> Every workout scores.
            </h1>
            <p className="mt-5 text-lg text-zinc-300">
              Run, lift, swim or stretch. Everything you log earns points, and your friends can see
              exactly how far ahead of them you are.
            </p>
            {challenge && (
              <p className="mt-5 text-lg font-semibold">
                {formatDateRange(challenge.startDate, challenge.endDate)}
              </p>
            )}
            <Link href={joinHref} className={`${primaryPill} mt-8 w-full sm:w-auto`}>
              {joinLabel}
            </Link>
          </div>
        </section>

        {calculator.length > 0 && (
          <section className="border-t border-zinc-800 bg-zinc-950">
            <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
              <h2 className="text-balance text-4xl font-black uppercase leading-none tracking-tight sm:text-6xl">
                What’s your workout worth?
              </h2>
              <p className="mb-12 mt-4 max-w-xl text-lg text-zinc-400">
                Pick something you’d actually do. These are the real scoring rules for{" "}
                {challenge?.name}.
              </p>
              <PointsCalculator activities={calculator} />
            </div>
          </section>
        )}

        <section className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
          <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
            <h2 className="text-balance text-4xl font-black uppercase leading-none tracking-tight sm:text-6xl">
              Don’t break the streak
            </h2>
            <div className="max-w-xl space-y-4 text-lg text-zinc-300">
              <p>
                Score {streakPoints} points in a day and your streak grows. Each day adds bonus
                points equal to its length: one on day one, ten on day ten, thirty on day thirty.
              </p>
              <p>Skip a day and you start again from one.</p>
              <p>
                Log by hand in seconds, or connect Strava and let your workouts log themselves.
              </p>
            </div>
          </div>

          <h2 className="mt-24 text-balance text-4xl font-black uppercase leading-none tracking-tight sm:mt-32 sm:text-6xl">
            Then the games start
          </h2>
          <p className="mt-4 max-w-xl text-lg text-zinc-400">
            Some weeks come with a twist, so nobody is safe at the top and nobody is out of it at
            the bottom.
          </p>
          <dl className="mt-10">
            {weeklyGames.map((game) => (
              <div
                key={game.name}
                className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-2 border-t border-zinc-800 py-6 sm:grid-cols-[14rem_1fr_auto]"
              >
                <dt className="text-xl font-bold">{game.name}</dt>
                <dd className="col-span-2 row-start-2 max-w-xl text-zinc-400 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                  {game.rule}
                </dd>
                <dd className="text-3xl font-black tabular-nums sm:col-start-3 sm:text-4xl">
                  {game.points}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="border-t border-zinc-800">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-8 px-5 py-20 sm:py-28 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-balance text-4xl font-black uppercase leading-none tracking-tight sm:text-6xl">
                Bring your rivals
              </h2>
              {pastSeasons.length > 0 && (
                <p className="mt-4 text-lg text-zinc-400">
                  {pastSeasons
                    .map((season) => `${season.people} people joined in ${season.endDate.slice(0, 4)}`)
                    .join(", ")
                    .replaceAll(/, (\d+) people joined/g, ", $1")}
                  .
                </p>
              )}
            </div>
            <Link href={joinHref} className={`${primaryPill} w-full shrink-0 sm:w-auto`}>
              {joinLabel}
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-800">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-4 px-5 py-8 text-sm text-zinc-500">
          <p>Competition for a good cause</p>
          <Link href="/sign-in" className="hover:text-white">
            Sign in
          </Link>
        </div>
      </footer>
    </div>
  );
}
