import { mutation, internalMutation } from "../_generated/server";
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { encryptKey } from "../lib/stripe";
import { requireChallengeAdmin } from "../lib/challengeAdmin";

/** Stripe's confirmations can't be trusted without the active mode's webhook secret. */
function assertWebhookSecret(config: Partial<Doc<"challengePaymentConfig">>) {
  if (!config.priceInCents) return;
  const [secretKey, webhookSecret, mode] = config.testMode
    ? [config.stripeTestSecretKey, config.stripeTestWebhookSecret, "test"]
    : [config.stripeSecretKey, config.stripeWebhookSecret, "live"];
  if (secretKey && !webhookSecret) {
    throw new ConvexError(`Add the ${mode} webhook secret before taking payments.`);
  }
}

/**
 * Save or update payment configuration for a challenge
 */
export const savePaymentConfig = mutation({
  args: {
    challengeId: v.id("challenges"),
    stripeSecretKey: v.optional(v.string()),
    stripePublishableKey: v.optional(v.string()),
    stripeTestSecretKey: v.optional(v.string()),
    stripeTestPublishableKey: v.optional(v.string()),
    stripeWebhookSecret: v.optional(v.string()),
    stripeTestWebhookSecret: v.optional(v.string()),
    testMode: v.boolean(),
    priceInCents: v.number(),
    currency: v.optional(v.string()),
    allowCustomAmount: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireChallengeAdmin(ctx, args.challengeId);

    const now = Date.now();

    // Check if config already exists
    const existingConfig = await ctx.db
      .query("challengePaymentConfig")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .first();

    // Prepare the data - encrypt secret keys
    const configData = {
      challengeId: args.challengeId,
      testMode: args.testMode,
      priceInCents: args.priceInCents,
      currency: args.currency || "usd",
      allowCustomAmount: args.allowCustomAmount,
      updatedAt: now,
      stripeSecretKey: args.stripeSecretKey ? encryptKey(args.stripeSecretKey) : undefined,
      stripePublishableKey: args.stripePublishableKey,
      stripeTestSecretKey: args.stripeTestSecretKey ? encryptKey(args.stripeTestSecretKey) : undefined,
      stripeTestPublishableKey: args.stripeTestPublishableKey,
      stripeWebhookSecret: args.stripeWebhookSecret ? encryptKey(args.stripeWebhookSecret) : undefined,
      stripeTestWebhookSecret: args.stripeTestWebhookSecret ? encryptKey(args.stripeTestWebhookSecret) : undefined,
    };

    if (existingConfig) {
      // Update existing config - only include defined values
      const patchData: Record<string, any> = {
        testMode: configData.testMode,
        priceInCents: configData.priceInCents,
        currency: configData.currency,
        allowCustomAmount: configData.allowCustomAmount,
        updatedAt: configData.updatedAt,
      };
      if (configData.stripeSecretKey) patchData.stripeSecretKey = configData.stripeSecretKey;
      if (configData.stripePublishableKey) patchData.stripePublishableKey = configData.stripePublishableKey;
      if (configData.stripeTestSecretKey) patchData.stripeTestSecretKey = configData.stripeTestSecretKey;
      if (configData.stripeTestPublishableKey) patchData.stripeTestPublishableKey = configData.stripeTestPublishableKey;
      if (configData.stripeWebhookSecret) patchData.stripeWebhookSecret = configData.stripeWebhookSecret;
      if (configData.stripeTestWebhookSecret) patchData.stripeTestWebhookSecret = configData.stripeTestWebhookSecret;

      assertWebhookSecret({ ...existingConfig, ...patchData });
      await ctx.db.patch(existingConfig._id, patchData);
      return { configId: existingConfig._id, updated: true };
    } else {
      // Create new config
      assertWebhookSecret(configData);
      const configId = await ctx.db.insert("challengePaymentConfig", {
        ...configData,
        createdAt: now,
      });
      return { configId, updated: false };
    }
  },
});

/**
 * Toggle test mode for a challenge
 */
export const toggleTestMode = mutation({
  args: {
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    await requireChallengeAdmin(ctx, args.challengeId);

    const config = await ctx.db
      .query("challengePaymentConfig")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .first();

    if (!config) {
      throw new Error("Payment config not found");
    }

    assertWebhookSecret({ ...config, testMode: !config.testMode });
    await ctx.db.patch(config._id, {
      testMode: !config.testMode,
      updatedAt: Date.now(),
    });

    return { testMode: !config.testMode };
  },
});

/**
 * Delete payment configuration for a challenge
 */
export const deletePaymentConfig = mutation({
  args: {
    challengeId: v.id("challenges"),
  },
  handler: async (ctx, args) => {
    await requireChallengeAdmin(ctx, args.challengeId);

    const config = await ctx.db
      .query("challengePaymentConfig")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .first();

    if (!config) {
      throw new Error("Payment config not found");
    }

    await ctx.db.delete(config._id);

    return { success: true };
  },
});

/**
 * Internal version of savePaymentConfig for the HTTP API.
 * Auth is handled by the HTTP layer (API key + admin check); this skips
 * Convex identity validation so it can be called from httpAction context.
 */
export const savePaymentConfigInternal = internalMutation({
  args: {
    challengeId: v.id("challenges"),
    stripeSecretKey: v.optional(v.string()),
    stripePublishableKey: v.optional(v.string()),
    stripeTestSecretKey: v.optional(v.string()),
    stripeTestPublishableKey: v.optional(v.string()),
    stripeWebhookSecret: v.optional(v.string()),
    stripeTestWebhookSecret: v.optional(v.string()),
    testMode: v.boolean(),
    priceInCents: v.number(),
    currency: v.optional(v.string()),
    allowCustomAmount: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    const existingConfig = await ctx.db
      .query("challengePaymentConfig")
      .withIndex("challengeId", (q) => q.eq("challengeId", args.challengeId))
      .first();

    const configData = {
      challengeId: args.challengeId,
      testMode: args.testMode,
      priceInCents: args.priceInCents,
      currency: args.currency || "usd",
      allowCustomAmount: args.allowCustomAmount,
      updatedAt: now,
      stripeSecretKey: args.stripeSecretKey ? encryptKey(args.stripeSecretKey) : undefined,
      stripePublishableKey: args.stripePublishableKey,
      stripeTestSecretKey: args.stripeTestSecretKey ? encryptKey(args.stripeTestSecretKey) : undefined,
      stripeTestPublishableKey: args.stripeTestPublishableKey,
      stripeWebhookSecret: args.stripeWebhookSecret ? encryptKey(args.stripeWebhookSecret) : undefined,
      stripeTestWebhookSecret: args.stripeTestWebhookSecret ? encryptKey(args.stripeTestWebhookSecret) : undefined,
    };

    if (existingConfig) {
      const patchData: Record<string, any> = {
        testMode: configData.testMode,
        priceInCents: configData.priceInCents,
        currency: configData.currency,
        allowCustomAmount: configData.allowCustomAmount,
        updatedAt: configData.updatedAt,
      };
      if (configData.stripeSecretKey) patchData.stripeSecretKey = configData.stripeSecretKey;
      if (configData.stripePublishableKey) patchData.stripePublishableKey = configData.stripePublishableKey;
      if (configData.stripeTestSecretKey) patchData.stripeTestSecretKey = configData.stripeTestSecretKey;
      if (configData.stripeTestPublishableKey) patchData.stripeTestPublishableKey = configData.stripeTestPublishableKey;
      if (configData.stripeWebhookSecret) patchData.stripeWebhookSecret = configData.stripeWebhookSecret;
      if (configData.stripeTestWebhookSecret) patchData.stripeTestWebhookSecret = configData.stripeTestWebhookSecret;

      assertWebhookSecret({ ...existingConfig, ...patchData });
      await ctx.db.patch(existingConfig._id, patchData);
      return { configId: existingConfig._id, updated: true };
    } else {
      assertWebhookSecret(configData);
      const configId = await ctx.db.insert("challengePaymentConfig", {
        ...configData,
        createdAt: now,
      });
      return { configId, updated: false };
    }
  },
});
