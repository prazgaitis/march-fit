import { ConvexError, v } from "convex/values";
import { internalMutation, mutation } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireCurrentUser } from "../lib/ids";
import {
  parseApnsConfig,
  normalizeApnsToken,
  normalizeBundleId,
  normalizeDeviceId,
} from "../lib/push";

const environmentValidator = v.union(
  v.literal("sandbox"),
  v.literal("production"),
);

/**
 * Opt-in registration of an iOS APNs device token for the authenticated user.
 * Transfers ownership if the same APNs token or physical deviceId was
 * previously bound to a different user, and deduplicates rotated tokens.
 */
export const registerDevice = mutation({
  args: {
    deviceId: v.string(),
    token: v.string(),
    environment: environmentValidator,
    bundleId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);

    const deviceId = normalizeDeviceId(args.deviceId);
    if (!deviceId) {
      throw new ConvexError({ code: "invalid_argument", message: "Invalid deviceId" });
    }
    const token = normalizeApnsToken(args.token);
    if (!token) {
      throw new ConvexError({ code: "invalid_argument", message: "Invalid APNs device token" });
    }
    const bundleId = normalizeBundleId(args.bundleId);
    if (!bundleId) {
      throw new ConvexError({ code: "invalid_argument", message: "Invalid bundleId" });
    }

    const now = Date.now();

    const [byToken, byDevice] = await Promise.all([
      ctx.db
        .query("pushDevices")
        .withIndex("tokenEnvironment", (q) =>
          q.eq("token", token).eq("environment", args.environment),
        )
        .collect(),
      ctx.db
        .query("pushDevices")
        .withIndex("deviceIdEnvironment", (q) =>
          q.eq("deviceId", deviceId).eq("environment", args.environment),
        )
        .collect(),
    ]);

    // Merge matching records without duplicates.
    const matched = new Map<Id<"pushDevices">, (typeof byToken)[number]>();
    for (const row of byToken) matched.set(row._id, row);
    for (const row of byDevice) matched.set(row._id, row);

    const existingRows = Array.from(matched.values());
    const primary = existingRows[0];

    if (primary) {
      // Remove any secondary duplicate rows for this device/token in this environment.
      for (const extra of existingRows.slice(1)) {
        await ctx.db.delete(extra._id);
      }

      await ctx.db.patch(primary._id, {
        userId: user._id,
        platform: "ios",
        environment: args.environment,
        bundleId,
        deviceId,
        token,
        enabled: true,
        disabledReason: undefined,
        disabledAt: undefined,
        lastSeenAt: now,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("pushDevices", {
        userId: user._id,
        platform: "ios",
        environment: args.environment,
        bundleId,
        deviceId,
        token,
        enabled: true,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      });
    }

    const config = parseApnsConfig(process.env);
    return {
      deliveryReady: config?.environment === args.environment && config.bundleId === bundleId,
      registered: true,
      enabled: true,
      environment: args.environment,
    };
  },
});

/**
 * Unregister (opt-out or signout cleanup) iOS APNs registrations owned by the
 * authenticated user. Enforces strict user ownership: a user can never remove
 * another user's registration.
 */
export const unregisterDevice = mutation({
  args: {
    deviceId: v.optional(v.string()),
    token: v.optional(v.string()),
    environment: v.optional(environmentValidator),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);

    const deviceId = args.deviceId ? normalizeDeviceId(args.deviceId) : null;
    const token = args.token ? normalizeApnsToken(args.token) : null;

    if (!deviceId && !token) {
      return { unregistered: 0 };
    }

    const toDelete = new Set<Id<"pushDevices">>();

    if (deviceId) {
      const rows = await ctx.db
        .query("pushDevices")
        .withIndex("deviceIdUserId", (q) =>
          q.eq("deviceId", deviceId).eq("userId", user._id),
        )
        .collect();
      for (const row of rows) {
        if (!args.environment || row.environment === args.environment) {
          toDelete.add(row._id);
        }
      }
    }

    if (token) {
      if (args.environment) {
        const env = args.environment;
        const rows = await ctx.db
          .query("pushDevices")
          .withIndex("tokenEnvironment", (q) =>
            q.eq("token", token).eq("environment", env),
          )
          .collect();
        for (const row of rows) {
          if (row.userId === user._id) {
            toDelete.add(row._id);
          }
        }
      } else {
        const rows = await ctx.db
          .query("pushDevices")
          .withIndex("userId", (q) => q.eq("userId", user._id))
          .collect();
        for (const row of rows) {
          if (row.token === token) {
            toDelete.add(row._id);
          }
        }
      }
    }

    for (const id of toDelete) {
      await ctx.db.delete(id);
    }

    return { unregistered: toDelete.size };
  },
});

/**
 * Atomically claim a push delivery slot for (notificationId, deviceId).
 * Guarantees idempotency: a second attempt for the same pair returns claimed: false.
 */
export const claimDelivery = internalMutation({
  args: {
    notificationId: v.id("notifications"),
    deviceId: v.id("pushDevices"),
    userId: v.id("users"),
    environment: environmentValidator,
    apnsId: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("pushDeliveries")
      .withIndex("notificationDevice", (q) =>
        q.eq("notificationId", args.notificationId).eq("deviceId", args.deviceId),
      )
      .first();

    if (existing) {
      return { claimed: false as const };
    }

    const device = await ctx.db.get(args.deviceId);
    if (
      !device ||
      !device.enabled ||
      device.userId !== args.userId ||
      device.environment !== args.environment
    ) {
      return { claimed: false as const };
    }

    const now = Date.now();
    const deliveryId = await ctx.db.insert("pushDeliveries", {
      notificationId: args.notificationId,
      deviceId: args.deviceId,
      userId: args.userId,
      environment: args.environment,
      apnsId: args.apnsId,
      status: "sending",
      createdAt: now,
      updatedAt: now,
    });

    return { claimed: true as const, deliveryId };
  },
});

/**
 * Record the final APNs delivery outcome and automatically disable permanently
 * invalid tokens (410 Unregistered, 400 BadDeviceToken, DeviceTokenNotForTopic).
 */
export const recordDeliveryResult = internalMutation({
  args: {
    deliveryId: v.id("pushDeliveries"),
    deviceId: v.id("pushDevices"),
    status: v.union(
      v.literal("sent"),
      v.literal("skipped_unconfigured"),
      v.literal("invalid_token"),
      v.literal("failed"),
    ),
    httpStatus: v.optional(v.number()),
    apnsReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    await ctx.db.patch(args.deliveryId, {
      status: args.status,
      httpStatus: args.httpStatus,
      apnsReason: args.apnsReason,
      sentAt: args.status === "sent" ? now : undefined,
      updatedAt: now,
    });

    if (args.status === "invalid_token") {
      const device = await ctx.db.get(args.deviceId);
      if (device && device.enabled) {
        await ctx.db.patch(args.deviceId, {
          enabled: false,
          disabledReason: args.apnsReason ?? "invalid_token",
          disabledAt: now,
          updatedAt: now,
        });
      }
    }
  },
});
