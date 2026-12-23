import { notFound } from "next/navigation";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { getCurrentUser } from "@/lib/auth";
import { ActivityDetailContent } from "./activity-detail-content";
import { fetchAuthQuery } from "@/lib/server-auth";

interface ActivityDetailPageProps {
  params: Promise<{ id: string; activityId: string }>;
}

export default async function ActivityDetailPage({
  params,
}: ActivityDetailPageProps) {
  const [user, { id: challengeId, activityId }] = await Promise.all([
    getCurrentUser(),
    params,
  ]);
  if (!user) return null;

  const challenge = await fetchAuthQuery(api.queries.challenges.getById, {
    challengeId: challengeId as Id<"challenges">,
  });

  if (!challenge) notFound();

  return (
    <ActivityDetailContent
      challengeId={challengeId}
      activityId={activityId}
    />
  );
}
