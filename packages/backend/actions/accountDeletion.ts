"use node";

import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { deleteCloudflareMedia } from "../lib/cloudflareApi";
import { httpRefreshStravaToken } from "./strava";

const MAX_ATTEMPTS = 6;

/** Remove a deleted member's photos and videos, trying again later if any fail. */
export const removeMedia = internalAction({
  args: { media: v.array(v.string()), attempt: v.optional(v.number()) },
  handler: async (ctx, { media, attempt = 1 }) => {
    const failed: string[] = [];
    for (const id of media.filter((id) => /^cf[is]:/.test(id))) {
      try {
        await deleteCloudflareMedia(id);
      } catch (error) {
        console.error("[account deletion] media not removed", id, error);
        failed.push(id);
      }
    }
    if (failed.length && attempt < MAX_ATTEMPTS) {
      await ctx.scheduler.runAfter(
        60_000 * 4 ** attempt,
        internal.actions.accountDeletion.removeMedia,
        { media: failed, attempt: attempt + 1 },
      );
    }
  },
});

/** Tell Strava to stop sharing a deleted member's activities. */
export const disconnectStrava = internalAction({
  args: {
    accessToken: v.string(),
    refreshToken: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
  },
  handler: async (_ctx, args) => {
    const expired = (args.expiresAt ?? 0) < Date.now() / 1000 + 60;
    const accessToken =
      expired && args.refreshToken
        ? (await httpRefreshStravaToken(args.refreshToken)).access_token
        : args.accessToken;
    const response = await fetch("https://www.strava.com/oauth/deauthorize", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    // 401 means they already disconnected it on Strava's side.
    if (!response.ok && response.status !== 401) {
      throw new Error(`Strava deauthorize failed: ${response.status}`);
    }
  },
});
