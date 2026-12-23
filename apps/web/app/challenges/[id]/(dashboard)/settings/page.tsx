import { notFound } from "next/navigation";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { getCurrentUser } from "@/lib/auth";
import { SettingsContent } from "./settings-content";
import { fetchAuthQuery } from "@/lib/server-auth";

interface SettingsPageProps {
  params: Promise<{ id: string }>;
}

export default async function SettingsPage({ params }: SettingsPageProps) {
  const [currentUser, { id }] = await Promise.all([getCurrentUser(), params]);
  if (!currentUser) return null;

  const challengeId = id as Id<"challenges">;
  const challenge = await fetchAuthQuery(api.queries.challenges.getById, {
    challengeId,
  });

  if (!challenge) notFound();

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <SettingsContent
        currentUser={currentUser}
        currentChallengeId={challenge._id}
        allowGenderEdit={challenge.allowGenderEdit ?? false}
        currentGender={currentUser.gender ?? null}
      />
    </div>
  );
}
