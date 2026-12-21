import { v } from "convex/values";
import { internalQuery, query } from "../_generated/server";
import { requireCurrentUser } from "../lib/ids";
import {
  isPushEligibleNotification,
  normalizeApnsToken,
  normalizeDeviceId,
} from "../lib/push";

const environmentValidator = v.union(
  v.literal("sandbox"),
  v.literal("production"),
);

/**
 * Check whether the current authenticated user has an active push registration
 * for a given deviceId and/or token.
 */
export const getDeviceStatus = query({
  args: {
    deviceId: v.optional(v.string()),
    token: v.optional(v.string()),
    environment: v.optional(environmentValidator),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);

    const deviceId = args.deviceId ? normalizeDeviceId(args.deviceId) : null;
    const token = args.token ? normalizeApnsToken(args.token) : null;

    if (deviceId) {
      const rows = await ctx.db
        .query("pushDevices")
        .withIndex("deviceIdUserId", (q) =>
          q.eq("deviceId", deviceId).eq("userId", user._id),
        )
        .collect();
      const matching = rows.filter(
        (r) => !args.environment || r.environment === args.environment,
      );
      if (matching.length > 0) {
        return {
          registered: true,
          enabled: matching.some((r) => r.enabled),
        };
      }
    }

    if (token) {
      const rows = await ctx.db
        .query("pushDevices")
        .withIndex("userId", (q) => q.eq("userId", user._id))
        .collect();
      const matching = rows.filter(
        (r) =>
          r.token === token &&
          (!args.environment || r.environment === args.environment),
      );
      if (matching.length > 0) {
        return {
          registered: true,
          enabled: matching.some((r) => r.enabled),
        };
      }
    }

    return {
      registered: false,
      enabled: false,
    };
  },
});

/**
 * Load minimal delivery context for a notification, strictly filtered to
 * enabled devices matching the server's APNs environment and bundleId.
 */
export const getDeliveryContext = internalQuery({
  args: {
    notificationId: v.id("notifications"),
    environment: environmentValidator,
    bundleId: v.string(),
  },
  handler: async (ctx, args) => {
    const notification = await ctx.db.get(args.notificationId);
    if (!notification) {
      return null;
    }

    if (
      !isPushEligibleNotification({
        userId: String(notification.userId),
        actorId: String(notification.actorId),
        type: notification.type,
      })
    ) {
      return null;
    }

    const devices = await ctx.db
      .query("pushDevices")
      .withIndex("userIdEnabled", (q) =>
        q.eq("userId", notification.userId).eq("enabled", true),
      )
      .collect();

    // Strict environment + bundleId isolation
    const eligibleDevices = devices.filter(
      (d) =>
        d.platform === "ios" &&
        d.environment === args.environment &&
        d.bundleId === args.bundleId,
    );

    if (eligibleDevices.length === 0) {
      return null;
    }

    const actor = await ctx.db.get(notification.actorId);
    const data =
      notification.data && typeof notification.data === "object"
        ? (notification.data as Record<string, unknown>)
        : undefined;

    return {
      notification: {
        id: notification._id,
        userId: notification.userId,
        actorId: notification.actorId,
        type: notification.type,
        challengeId:
          typeof data?.challengeId === "string" ? data.challengeId : undefined,
        activityId:
          typeof data?.activityId === "string" ? data.activityId : undefined,
      },
      actor: actor
        ? {
            name: actor.name ?? null,
            username: actor.username ?? null,
          }
        : null,
      devices: eligibleDevices.map((d) => ({
        id: d._id,
        token: d.token,
        environment: d.environment,
      })),
    };
  },
});
