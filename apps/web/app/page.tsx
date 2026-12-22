import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { api } from "@repo/backend";
import type { Doc, Id } from "@repo/backend/_generated/dataModel";

import { RibbonMark } from "@/components/brand/ribbon-mark";
import { primaryPill } from "@/components/site/pill";
import { SiteHeader } from "@/components/site/site-header";
import { getCurrentUser } from "@/lib/auth";
import { chooseHomePath, getChallengePhase, phaseLabel } from "@/lib/challenge-phase";
import { getConvexClient } from "@/lib/convex-server";
import { formatDateRange, toDateOnly } from "@/lib/date-only";
import { getToken } from "@/lib/server-auth";
import { getCachedFeaturedChallenge, getFeaturedChallenge, serverToday } from "@/lib/site-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "March Fitness",
  description:
    "A month-long fitness competition with friends. Log your workouts, earn points, see who wins.",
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
  const phase = challenge ? getChallengePhase(challenge, serverToday()) : null;

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip bg-[#141A27] text-[#F7F4F0]">
      {/* Warm rose & buttercream ambient glow on midnight navy */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[560px] bg-[radial-gradient(ellipse_55%_45%_at_42%_-5%,rgba(216,137,162,0.14),transparent_70%),radial-gradient(ellipse_50%_45%_at_60%_0%,rgba(236,208,120,0.1),transparent_70%)]"
      />

      <SiteHeader user={null} />

      <main className="relative flex flex-1 flex-col items-center justify-center px-5 pb-20 pt-8 sm:pb-24 sm:pt-10">
        <div className="flex w-full max-w-lg flex-col items-center text-center">
          <div className="flex h-36 w-36 items-center justify-center rounded-[28px] border border-[#F7F4F0]/10 bg-[#192030] p-6 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(247,244,240,0.08)] sm:h-40 sm:w-40">
            <RibbonMark mode="clasp" className="h-full w-full" />
          </div>

          <h1 className="mt-8 font-display text-5xl leading-[1.02] tracking-[-0.02em] text-[#F7F4F0] sm:text-6xl">
            March Fitness
          </h1>

          {/* Signature two-ribbon rule */}
          <div className="mt-5 flex h-1.5 w-36 overflow-hidden rounded-full">
            <span className="h-full w-1/2 bg-[#D889A2]" />
            <span className="h-full w-1/2 bg-[#ECD078]" />
          </div>

          {challenge && phase && (
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#ECD078]/20 bg-[#ECD078]/10 px-3.5 py-1 font-mono text-xs font-medium text-[#ECD078]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ECD078]" />
              <span>
                {phaseLabel(phase)} · {formatDateRange(challenge.startDate, challenge.endDate)}
              </span>
            </div>
          )}

          <p className="mt-6 max-w-md text-balance text-base leading-relaxed text-[#9BA7BE] sm:text-lg">
            A month-long fitness competition with friends. Log your workouts, earn points, see who
            wins.
          </p>

          <div className="mt-8 flex w-full justify-center sm:w-auto">
            <Link href={joinHref} className={`${primaryPill} w-full sm:w-auto`}>
              {joinLabel}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
