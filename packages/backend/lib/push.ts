/**
 * Pure APNs push notification helpers (runtime-agnostic: safe in Convex V8,
 * Convex Node actions, Next.js, and Vitest).
 */

export type ApnsEnvironment = "sandbox" | "production";

export interface ApnsConfig {
  environment: ApnsEnvironment;
  teamId: string;
  keyId: string;
  bundleId: string;
  privateKeyPem: string;
}

export interface MinimalApnsPayload {
  aps: {
    alert: {
      title: string;
      body: string;
    };
    sound: "default";
  };
  notificationId: string;
  type: string;
  challengeId?: string;
  activityId?: string;
}

export interface PushPayloadInput {
  notificationId: string;
  type: string;
  actorName?: string | null;
  actorUsername?: string | null;
  challengeId?: string | null;
  activityId?: string | null;
}

export const APNS_HOSTS: Record<ApnsEnvironment, string> = {
  sandbox: "https://api.sandbox.push.apple.com",
  production: "https://api.push.apple.com",
};

const SYSTEM_SELF_NOTIFICATION_TYPES = new Set([
  "strava_import",
  "strava_update",
  "achievement",
  "mini_game_partner_activity",
  "mini_game_hunter_activity",
  "mini_game_prey_activity",
  "mini_game_started",
  "mini_game_ended",
]);

const PERMANENT_BAD_TOKEN_REASONS = new Set([
  "BadDeviceToken",
  "Unregistered",
  "DeviceTokenNotForTopic",
]);

/**
 * Normalize and validate a hex-encoded APNs device token.
 * Apple APNs device tokens are 32+ bytes hex-encoded (64+ hex chars).
 */
export function normalizeApnsToken(raw: string): string | null {
  const normalized = raw.trim().toLowerCase();
  if (!/^[0-9a-f]{64,200}$/.test(normalized)) {
    return null;
  }
  return normalized;
}

/**
 * Normalize and validate a stable per-installation device identifier.
 */
export function normalizeDeviceId(raw: string): string | null {
  const normalized = raw.trim();
  if (!/^[a-zA-Z0-9._:-]{8,128}$/.test(normalized)) {
    return null;
  }
  return normalized;
}

/**
 * Normalize and validate an iOS reverse-DNS bundle identifier.
 */
export function normalizeBundleId(raw: string): string | null {
  const normalized = raw.trim();
  if (
    normalized.length > 128 ||
    !/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

/**
 * Determine whether a notification should trigger an iOS push.
 * Social notifications never push to the actor themselves; system notifications
 * (such as Strava import/update or achievements) are allowed when userId === actorId.
 */
export function isPushEligibleNotification(notification: {
  userId: string;
  actorId: string;
  type: string;
}): boolean {
  if (notification.userId === notification.actorId) {
    return SYSTEM_SELF_NOTIFICATION_TYPES.has(notification.type);
  }
  return true;
}

/**
 * Derive a deterministic RFC 4122 v5-style UUID from a seed string so APNs
 * `apns-id` is stable across retries for the same (notification, device) pair.
 */
export async function deterministicApnsUuid(seed: string): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed)),
  );
  // Set version (5) and variant (RFC 4122) bits on first 16 bytes.
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes.slice(0, 16))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Build a short, lock-screen-safe, minimal APNs payload.
 * Never includes private notes, full comment text, email addresses, or health metrics.
 */
export function buildMinimalApnsPayload(
  input: PushPayloadInput,
): MinimalApnsPayload {
  const actor =
    input.actorName?.trim() ||
    (input.actorUsername?.trim() ? `@${input.actorUsername.trim()}` : "Someone");

  let body: string;
  switch (input.type) {
    case "like":
      body = `${actor} liked your workout`;
      break;
    case "comment":
      body = `${actor} commented on your workout`;
      break;
    case "comment_like":
      body = `${actor} liked your comment`;
      break;
    case "comment_mention":
    case "mention":
      body = `${actor} mentioned you`;
      break;
    case "poke":
      body = `${actor} poked you`;
      break;
    case "repost":
      body = `${actor} reposted your workout`;
      break;
    case "activity_tag":
      body = `${actor} tagged you in a workout`;
      break;
    case "new_follower":
      body = `${actor} followed you`;
      break;
    case "strava_import":
      body = "Your Strava workout was imported";
      break;
    case "strava_update":
      body = "Your Strava workout was updated";
      break;
    case "achievement":
      body = "You earned a new achievement";
      break;
    case "mini_game_partner_activity":
      body = `${actor} logged a partner workout`;
      break;
    case "mini_game_hunter_activity":
      body = `${actor} logged a workout`;
      break;
    case "mini_game_prey_activity":
      body = `${actor} logged a workout`;
      break;
    case "feedback_comment":
      body = `${actor} replied to your feedback`;
      break;
    case "feedback_new":
      body = `${actor} sent feedback`;
      break;
    case "feedback_reply":
      body = `${actor} replied about their feedback`;
      break;
    case "feedback_response":
      body = `${actor} marked your feedback as fixed`;
      break;
    default:
      body = "You have a new notification";
      break;
  }

  const payload: MinimalApnsPayload = {
    aps: {
      alert: {
        title: "March Fit",
        body,
      },
      sound: "default",
    },
    notificationId: input.notificationId,
    type: input.type,
  };

  if (typeof input.challengeId === "string" && input.challengeId.length > 0) {
    payload.challengeId = input.challengeId;
  }
  if (typeof input.activityId === "string" && input.activityId.length > 0) {
    payload.activityId = input.activityId;
  }

  return payload;
}

/**
 * Build an APNs collapse identifier (<= 64 bytes) to coalesce duplicate or
 * rapidly repeated deliveries on the device.
 */
export function buildCollapseId(input: {
  notificationId: string;
  type: string;
  activityId?: string | null;
}): string {
  const raw = input.activityId
    ? `${input.type}:${input.activityId}`
    : `n:${input.notificationId}`;
  return raw.slice(0, 64);
}

/**
 * Parse APNs configuration from environment variables.
 * Returns null (inert) if any required credential is absent or malformed.
 */
export function parseApnsConfig(
  env: Record<string, string | undefined>,
): ApnsConfig | null {
  const rawEnv = env.APNS_ENVIRONMENT?.trim().toLowerCase();
  if (rawEnv !== "sandbox" && rawEnv !== "production") {
    return null;
  }

  const teamId = env.APNS_TEAM_ID?.trim();
  const keyId = env.APNS_KEY_ID?.trim();
  const bundleId = env.APNS_BUNDLE_ID
    ? normalizeBundleId(env.APNS_BUNDLE_ID)
    : null;
  const rawPrivateKey = env.APNS_PRIVATE_KEY?.trim();

  if (!teamId || !/^[A-Z0-9]{10}$/.test(teamId)) {
    return null;
  }
  if (!keyId || !/^[A-Z0-9]{10}$/.test(keyId)) {
    return null;
  }
  if (!bundleId || !rawPrivateKey) {
    return null;
  }

  const privateKeyPem = normalizePrivateKeyPem(rawPrivateKey);
  if (!privateKeyPem) {
    return null;
  }

  return {
    environment: rawEnv,
    teamId,
    keyId,
    bundleId,
    privateKeyPem,
  };
}

/**
 * Accept either a raw PEM string (with literal or escaped `\n`) or a
 * base64-encoded PEM string for APNS_PRIVATE_KEY.
 */
export function normalizePrivateKeyPem(raw: string): string | null {
  let candidate = raw.trim();
  if (!candidate) return null;

  if (candidate.includes("\\n")) {
    candidate = candidate.replace(/\\n/g, "\n");
  }

  if (
    !candidate.includes("BEGIN PRIVATE KEY") &&
    !candidate.includes("BEGIN EC PRIVATE KEY")
  ) {
    // Try base64-decoded PEM (using standard global `atob` for V8 + Node compatibility)
    try {
      const decoded = atob(candidate).trim();
      if (
        decoded.includes("BEGIN PRIVATE KEY") ||
        decoded.includes("BEGIN EC PRIVATE KEY")
      ) {
        candidate = decoded;
      } else {
        return null;
      }
    } catch {
      return null;
    }
  }

  if (
    !candidate.includes("END PRIVATE KEY") &&
    !candidate.includes("END EC PRIVATE KEY")
  ) {
    return null;
  }

  return candidate;
}

/**
 * Returns true if an APNs HTTP status + reason indicates the device token is
 * permanently invalid for this environment/topic and should be disabled.
 */
export function isPermanentApnsTokenError(
  httpStatus: number,
  reason?: string,
): boolean {
  if (httpStatus === 410) {
    return true;
  }
  if (httpStatus === 400 && reason && PERMANENT_BAD_TOKEN_REASONS.has(reason)) {
    return true;
  }
  return false;
}
