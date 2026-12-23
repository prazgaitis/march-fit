import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { getChallengeOrThrow } from "@/lib/challenge-helpers";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AdminActivityTypesTable } from "@/components/admin/admin-activity-types-table";
import { fetchAuthQuery } from "@/lib/server-auth";

interface ActivityTypesAdminPageProps {
  params: Promise<{ id: string }>;
}

export default async function ActivityTypesAdminPage({
  params,
}: ActivityTypesAdminPageProps) {
  const { id } = await params;
  const challenge = await getChallengeOrThrow(id);

  const adminStatus = await fetchAuthQuery<{ isAdmin: boolean; reason: "global_admin" | "creator" | "challenge_admin" | null }>(api.queries.participations.isUserChallengeAdmin, {
    challengeId: challenge.id as Id<"challenges">,
  });

  if (!adminStatus.isAdmin) {
    return null;
  }

  const [items, categories] = await Promise.all([
    fetchAuthQuery(api.queries.activityTypes.getByChallengeId, {
      challengeId: challenge.id as Id<"challenges">,
    }),
    fetchAuthQuery(api.queries.categories.getAll, {}),
  ]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Activity Types</CardTitle>
      </CardHeader>
      <CardContent>
        <AdminActivityTypesTable challengeId={challenge.id} items={items} categories={categories} />
      </CardContent>
    </Card>
  );
}
