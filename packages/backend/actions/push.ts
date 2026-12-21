"use node";

import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { internalAction } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { sendApnsNotification } from "../lib/apnsClient";
import {
  type ApnsEnvironment,
  buildCollapseId,
  buildMinimalApnsPayload,
  deterministicApnsUuid,
  parseApnsConfig,
} from "../lib/push";

type DeliveryContext = {
  notification: {
    id: Id<"notifications">;
    userId: Id<"users">;
    actorId: Id<"users">;
    type: string;
    challengeId?: string;
    activityId?: string;
  };
  actor: {
    name: string | null;
    username: string | null;
  } | null;
  devices: Array<{
    id: Id<"pushDevices">;
    token: string;
    environment: ApnsEnvironment;
  }>;
} | null;

const getDeliveryContextRef = makeFunctionReference<
  "query",
  {
    notificationId: Id<"notifications">;
    environment: ApnsEnvironment;
    bundleId: string;
  },
  DeliveryContext
>("queries/push:getDeliveryContext");

const claimDeliveryRef = makeFunctionReference<
  "mutation",
  {
    notificationId: Id<"notifications">;
    deviceId: Id<"pushDevices">;
    userId: Id<"users">;
    environment: ApnsEnvironment;
    apnsId: string;
  },
  { claimed: false } | { claimed: true; deliveryId: Id<"pushDeliveries"> }
>("mutations/push:claimDelivery");

const recordDeliveryResultRef = makeFunctionReference<
  "mutation",
  {
    deliveryId: Id<"pushDeliveries">;
    deviceId: Id<"pushDevices">;
    status: "sent" | "skipped_unconfigured" | "invalid_token" | "failed";
    httpStatus?: number;
    apnsReason?: string;
  },
  null
>("mutations/push:recordDeliveryResult");

/**
 * Deliver an APNs push notification for a newly inserted notification record.
 *
 * Completely inert when APNs environment variables are not configured.
 * Enforces environment + bundleId isolation and atomic per-device idempotency.
 */
export const deliverNotification = internalAction({
  args: {
    notificationId: v.id("notifications"),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    status: "unconfigured" | "noop" | "processed";
    sent: number;
    skipped: number;
    failed: number;
  }> => {
    const config = parseApnsConfig(process.env);
    if (!config) {
      return { status: "unconfigured", sent: 0, skipped: 0, failed: 0 };
    }

    const context = await ctx.runQuery(getDeliveryContextRef, {
      notificationId: args.notificationId,
      environment: config.environment,
      bundleId: config.bundleId,
    });

    if (!context || context.devices.length === 0) {
      return { status: "noop", sent: 0, skipped: 0, failed: 0 };
    }

    const payload = buildMinimalApnsPayload({
      notificationId: String(context.notification.id),
      type: context.notification.type,
      actorName: context.actor?.name,
      actorUsername: context.actor?.username,
      challengeId: context.notification.challengeId,
      activityId: context.notification.activityId,
    });

    const collapseId = buildCollapseId({
      notificationId: String(context.notification.id),
      type: context.notification.type,
      activityId: context.notification.activityId,
    });

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const device of context.devices) {
      const apnsId = await deterministicApnsUuid(
        `${String(context.notification.id)}:${String(device.id)}`,
      );

      const claim = await ctx.runMutation(claimDeliveryRef, {
        notificationId: context.notification.id,
        deviceId: device.id,
        userId: context.notification.userId,
        environment: config.environment,
        apnsId,
      });

      if (!claim.claimed) {
        skipped += 1;
        continue;
      }

      const result = await sendApnsNotification({
        config,
        deviceToken: device.token,
        deviceEnvironment: device.environment,
        payload,
        apnsId,
        collapseId,
      });

      await ctx.runMutation(recordDeliveryResultRef, {
        deliveryId: claim.deliveryId,
        deviceId: device.id,
        status: result.status,
        httpStatus: result.httpStatus,
        apnsReason: result.reason,
      });

      if (result.status === "sent") {
        sent += 1;
      } else {
        failed += 1;
      }
    }

    return { status: "processed", sent, skipped, failed };
  },
});
