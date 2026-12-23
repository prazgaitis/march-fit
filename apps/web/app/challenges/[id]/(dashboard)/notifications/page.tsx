import type { ComponentProps } from "react";
import { notFound } from "next/navigation";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { fetchAuthQuery } from "@/lib/server-auth";
import { getCurrentUser } from "@/lib/auth";
import { NotificationsList } from "./notifications-list";

interface NotificationsPageProps {
  params: Promise<{ id: string }>;
}

export default async function NotificationsPage({ params }: NotificationsPageProps) {
  const [user, { id }] = await Promise.all([getCurrentUser(), params]);
  if (!user) return null;

  const challengeId = id as Id<"challenges">;

  const [challenge, notifications] = await Promise.all([
    fetchAuthQuery(api.queries.challenges.getById, { challengeId }),
    fetchAuthQuery<ComponentProps<typeof NotificationsList>["notifications"]>(api.queries.notifications.getByUser, {
      userId: user._id,
    }),
  ]);

  if (!challenge) notFound();

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="mb-6 text-2xl font-bold">Notifications</h1>
      <NotificationsList
        notifications={notifications}
        challengeId={challenge._id}
        userId={user._id}
      />
    </div>
  );
}
