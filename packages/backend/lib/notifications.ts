/**
 * Notification helpers – dedup / rollup and batch insert.
 *
 * "Rollup" means: if a notification of the same type targeting the same
 * resource (activityId) already exists for this user within a recent window,
 * skip inserting a duplicate. This avoids spamming someone who gets 10 likes
 * in rapid succession.
 */

import { makeFunctionReference } from "convex/server";
import type { Id } from "../_generated/dataModel";
import { isBlockedBetween } from "./blocks";
import { isPushEligibleNotification, parseApnsConfig } from "./push";

const deliverNotificationRef = makeFunctionReference<
  "action",
  { notificationId: Id<"notifications"> }
>("actions/push:deliverNotification");

/** Rollup window – 1 hour */
const ROLLUP_WINDOW_MS = 60 * 60 * 1000;

/** Notification types that should be deduped within the rollup window. */
const ROLLUP_TYPES = new Set([
  "like", "comment", "comment_like", "feedback_comment",
  "mini_game_partner_activity", "mini_game_hunter_activity", "mini_game_prey_activity",
  "strava_import",
  "strava_update",
  "repost",
  "poke",
  "activity_tag",
]);

/** Sent by the people running a challenge, so blocking doesn't apply. */
export function isAdminNotice(type: string) {
  return type.startsWith("feedback_") || type.startsWith("admin_");
}

type Ctx = {
  db: any;
  scheduler?: {
    runAfter: (delayMs: number, fn: any, args: any) => Promise<any>;
  };
};

interface NotificationInsert {
  userId: Id<"users">;
  actorId: Id<"users">;
  type: string;
  data?: Record<string, unknown>;
  createdAt: number;
}

/**
 * Insert a notification, respecting rollup rules for certain types.
 *
 * For types in ROLLUP_TYPES, if a notification with the same
 * (userId, type, data.activityId) already exists within the rollup window
 * we skip inserting.
 */
export async function insertNotification(
  ctx: Ctx,
  notification: NotificationInsert,
): Promise<Id<"notifications"> | null> {
  // Admin replies still arrive, so blocking an admin can't hide a decision.
  if (
    !isAdminNotice(notification.type) &&
    (await isBlockedBetween(ctx, notification.userId, notification.actorId))
  ) {
    return null;
  }

  if (ROLLUP_TYPES.has(notification.type)) {
    const cutoff = notification.createdAt - ROLLUP_WINDOW_MS;
    const activityId = notification.data?.activityId;

    // Scan the user's recent notifications (desc order) and look for a match.
    const recent = await ctx.db
      .query("notifications")
      .withIndex("userId", (q: any) => q.eq("userId", notification.userId))
      .order("desc")
      .take(50);

    const dedupByActor = notification.type.startsWith("mini_game_") || notification.type === "strava_import" || notification.type === "strava_update" || notification.type === "poke";
    const isDuplicate = recent.some(
      (n: any) =>
        n.type === notification.type &&
        n.createdAt >= cutoff &&
        (dedupByActor
          ? n.actorId === notification.actorId
          : activityId ? n.data?.activityId === activityId : true),
    );

    if (isDuplicate) {
      return null;
    }
  }

  const notificationId = await ctx.db.insert("notifications", notification);

  // Schedule opt-in iOS push delivery only when the recipient has an active
  // registered push device. Avoids unnecessary scheduler invocations for
  // non-opted-in users and keeps APNs completely inert when unconfigured.
  if (
    ctx.scheduler &&
    parseApnsConfig(process.env) &&
    isPushEligibleNotification({
      userId: String(notification.userId),
      actorId: String(notification.actorId),
      type: notification.type,
    })
  ) {
    const activeDevice = await ctx.db
      .query("pushDevices")
      .withIndex("userIdEnabled", (q: any) =>
        q.eq("userId", notification.userId).eq("enabled", true),
      )
      .first();

    if (activeDevice) {
      await ctx.scheduler.runAfter(0, deliverNotificationRef, {
        notificationId,
      });
    }
  }

  return notificationId;
}
