import "server-only";

import { cache } from "react";
import { api } from "@repo/backend";
import type { FunctionReturnType } from "convex/server";
import { getConvexClient } from "@/lib/convex-server";

/** The challenge and person behind an invite link. Works signed out. */
export const getInvite = cache(async (code: string) => {
  const invite: FunctionReturnType<typeof api.queries.challengeInvites.resolveInviteCode> =
    await getConvexClient().query(api.queries.challengeInvites.resolveInviteCode, { code });
  if (!invite) return null;
  return {
    challengeId: invite.challengeId as string,
    challengeName: invite.challengeName as string,
    startDate: invite.startDate as string,
    endDate: invite.endDate as string,
    inviterName: (invite.inviter.name || invite.inviter.username) as string,
  };
});
