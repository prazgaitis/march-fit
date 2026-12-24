import type { Metadata } from "next";
import Link from "next/link";

import { JoinPage } from "@/components/join/join-page";
import { primaryPill } from "@/components/site/pill";
import { SiteHeader } from "@/components/site/site-header";
import { getCurrentUser } from "@/lib/auth";
import { getInvite } from "@/lib/invite";
import { formatDateRange } from "@/lib/date-only";

interface InvitePageProps {
  params: Promise<{ id: string; code: string }>;
}

export async function generateMetadata({ params }: InvitePageProps): Promise<Metadata> {
  const invite = await getInvite((await params).code);
  if (!invite) return {};
  const title = `${invite.inviterName} invited you to ${invite.challengeName}`;
  const description = formatDateRange(invite.startDate, invite.endDate);
  return {
    title,
    description,
    openGraph: { title, description, siteName: "March Fitness" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function InvitePage({ params }: InvitePageProps) {
  const { id, code } = await params;
  const invite = await getInvite(code);

  if (!invite) {
    return (
      <div className="min-h-dvh bg-black text-white">
        <SiteHeader user={await getCurrentUser()} />
        <main className="mx-auto max-w-6xl px-5 py-20">
          <h1 className="text-4xl font-black uppercase tracking-tight sm:text-5xl">
            This invite link doesn’t work
          </h1>
          <p className="mb-8 mt-4 max-w-md text-lg text-zinc-300">
            It may have been copied incompletely. Ask your friend to send it again, or see what’s
            open to join.
          </p>
          <Link href="/challenges" className={primaryPill}>
            See challenges
          </Link>
        </main>
      </div>
    );
  }

  return (
    <JoinPage
      challengeId={invite.challengeId}
      returnPath={`/challenges/${id}/invite/${code}`}
      invite={{ code, inviterName: invite.inviterName }}
    />
  );
}
