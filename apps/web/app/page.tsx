import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api } from "@repo/backend";
import type { Doc, Id } from "@repo/backend/_generated/dataModel";

import { CountdownBoard } from "@/components/brand/countdown-board";
import { FlipBoard } from "@/components/brand/flip-board";
import { primaryPill } from "@/components/site/pill";
import { SiteHeader } from "@/components/site/site-header";
import { getCurrentUser } from "@/lib/auth";
import { chooseHomePath } from "@/lib/challenge-phase";
import { getConvexClient } from "@/lib/convex-server";
import { formatDateRange, toDateOnly } from "@/lib/date-only";
import { getToken } from "@/lib/server-auth";
import { getCachedFeaturedChallenge, getFeaturedChallenge, serverToday } from "@/lib/site-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "March Fitness",
  description:
    "A month-long fitness competition with friends. Log your workouts, get points, see who wins.",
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

export default async function Home() {
  // Without a token there's nobody to look up, so go straight to the public page.
  if (await getToken()) {
    const user = await getCurrentUser();
    if (user) redirect(await getHomePath(user._id));
  }

  const challenge = await getCachedFeaturedChallenge();
  const joinHref = challenge ? `/challenges/${challenge.id}` : "/sign-up";
  const joinLabel = challenge ? `Join ${challenge.name}` : "Create an account";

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
              today={serverToday()}
            />
          ) : (
            <FlipBoard rows={["MARCH  ", "FITNESS"]} label="March Fitness" />
          )}

          <div>
            <h1 className="text-balance text-4xl font-black uppercase leading-[0.95] tracking-tight sm:text-5xl lg:text-4xl xl:text-5xl">
              {challenge
                ? formatDateRange(challenge.startDate, challenge.endDate)
                : "A month-long fitness competition"}
            </h1>
            <p className="mt-5 text-lg text-zinc-300">
              A month-long fitness competition with friends. Log your workouts, get points, see who
              wins.
            </p>
            <Link href={joinHref} className={`${primaryPill} mt-8 w-full sm:w-auto`}>
              {joinLabel}
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
