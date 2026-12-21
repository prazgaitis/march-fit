import crypto from "node:crypto";
import { makeFunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "@repo/backend/_generated/dataModel";
import {
  buildCollapseId,
  buildMinimalApnsPayload,
  deterministicApnsUuid,
  isPermanentApnsTokenError,
  isPushEligibleNotification,
  normalizeApnsToken,
  normalizeBundleId,
  normalizeDeviceId,
  parseApnsConfig,
} from "../../../../packages/backend/lib/push";
import {
  type ApnsHttp2Request,
  resetApnsJwtCache,
  sendApnsNotification,
  signApnsJwt,
} from "../../../../packages/backend/lib/apnsClient";
import { insertNotification } from "../../../../packages/backend/lib/notifications";
import { createTestContext, createTestUser } from "../helpers/convex";

const registerDeviceRef = makeFunctionReference<"mutation">(
  "mutations/push:registerDevice",
);
const unregisterDeviceRef = makeFunctionReference<"mutation">(
  "mutations/push:unregisterDevice",
);
const claimDeliveryRef = makeFunctionReference<"mutation">(
  "mutations/push:claimDelivery",
);
const recordDeliveryResultRef = makeFunctionReference<"mutation">(
  "mutations/push:recordDeliveryResult",
);
const getDeviceStatusRef = makeFunctionReference<"query">(
  "queries/push:getDeviceStatus",
);
const getDeliveryContextRef = makeFunctionReference<"query">(
  "queries/push:getDeliveryContext",
);
const deliverNotificationRef = makeFunctionReference<"action">(
  "actions/push:deliverNotification",
);

const VALID_TOKEN_A = "a".repeat(64);
const VALID_TOKEN_B = "b".repeat(64);
const VALID_DEVICE_1 = "11111111-2222-3333-4444-555555555555";
const VALID_DEVICE_2 = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const BUNDLE_ID = "fit.march.ios";

function generateTestEcKeyPair() {
  return crypto.generateKeyPairSync("ec", {
    namedCurve: "P-256",
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
}

describe("Push pure helpers", () => {
  it("normalizes and validates APNs tokens, device IDs, and bundle IDs", () => {
    expect(normalizeApnsToken("  " + "AB".repeat(32) + " ")).toBe(
      "ab".repeat(32),
    );
    expect(normalizeApnsToken("short")).toBeNull();
    expect(normalizeApnsToken("z".repeat(64))).toBeNull();

    expect(normalizeDeviceId(VALID_DEVICE_1)).toBe(VALID_DEVICE_1);
    expect(normalizeDeviceId("short")).toBeNull();
    expect(normalizeDeviceId("bad space id!!")).toBeNull();

    expect(normalizeBundleId("fit.march.ios")).toBe("fit.march.ios");
    expect(normalizeBundleId("notabundle")).toBeNull();
  });

  it("returns null (inert) when APNs env config is missing or invalid", () => {
    const { privateKey } = generateTestEcKeyPair();
    expect(parseApnsConfig({})).toBeNull();
    expect(
      parseApnsConfig({
        APNS_ENVIRONMENT: "staging",
        APNS_TEAM_ID: "ABCDE12345",
        APNS_KEY_ID: "12345ABCDE",
        APNS_BUNDLE_ID: BUNDLE_ID,
        APNS_PRIVATE_KEY: privateKey,
      }),
    ).toBeNull();
    expect(
      parseApnsConfig({
        APNS_ENVIRONMENT: "sandbox",
        APNS_TEAM_ID: "ABCDE12345",
        APNS_KEY_ID: "12345ABCDE",
        APNS_BUNDLE_ID: BUNDLE_ID,
      }),
    ).toBeNull();

    // Accepts escaped newlines and base64-encoded PEM
    const escaped = parseApnsConfig({
      APNS_ENVIRONMENT: "sandbox",
      APNS_TEAM_ID: "ABCDE12345",
      APNS_KEY_ID: "12345ABCDE",
      APNS_BUNDLE_ID: BUNDLE_ID,
      APNS_PRIVATE_KEY: privateKey.replace(/\n/g, "\\n"),
    });
    expect(escaped?.environment).toBe("sandbox");

    const b64 = parseApnsConfig({
      APNS_ENVIRONMENT: "production",
      APNS_TEAM_ID: "ABCDE12345",
      APNS_KEY_ID: "12345ABCDE",
      APNS_BUNDLE_ID: BUNDLE_ID,
      APNS_PRIVATE_KEY: Buffer.from(privateKey, "utf8").toString("base64"),
    });
    expect(b64?.environment).toBe("production");
    expect(b64?.privateKeyPem).toContain("BEGIN PRIVATE KEY");
  });

  it("builds minimal lock-screen-safe APNs payloads without private content", () => {
    const payload = buildMinimalApnsPayload({
      notificationId: "notif_123",
      type: "comment",
      actorName: "Alex",
      actorUsername: "alex",
      challengeId: "chal_1",
      activityId: "act_1",
    });

    expect(payload).toEqual({
      aps: {
        alert: {
          title: "March Fit",
          body: "Alex commented on your workout",
        },
        sound: "default",
      },
      notificationId: "notif_123",
      type: "comment",
      challengeId: "chal_1",
      activityId: "act_1",
    });

    expect(
      buildCollapseId({
        notificationId: "notif_123",
        type: "comment",
        activityId: "act_1",
      }),
    ).toBe("comment:act_1");
  });

  it("derives deterministic RFC 4122 UUIDs and classifies permanent token errors", async () => {
    const id1 = await deterministicApnsUuid("n1:d1");
    const id2 = await deterministicApnsUuid("n1:d1");
    const id3 = await deterministicApnsUuid("n1:d2");

    expect(id1).toBe(id2);
    expect(id1).not.toBe(id3);
    expect(id1).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    expect(isPermanentApnsTokenError(410, "Unregistered")).toBe(true);
    expect(isPermanentApnsTokenError(400, "BadDeviceToken")).toBe(true);
    expect(isPermanentApnsTokenError(400, "DeviceTokenNotForTopic")).toBe(true);
    expect(isPermanentApnsTokenError(429, "TooManyRequests")).toBe(false);
    expect(isPermanentApnsTokenError(500, "InternalServerError")).toBe(false);

    expect(
      isPushEligibleNotification({ userId: "u1", actorId: "u1", type: "like" }),
    ).toBe(false);
    expect(
      isPushEligibleNotification({
        userId: "u1",
        actorId: "u1",
        type: "strava_import",
      }),
    ).toBe(true);
  });
});

describe("APNs client (mocked HTTP/2 transport, no real sends)", () => {
  beforeEach(() => {
    resetApnsJwtCache();
  });

  it("signs verifiable ES256 APNs provider JWTs", () => {
    const { privateKey, publicKey } = generateTestEcKeyPair();
    const jwt = signApnsJwt(
      { teamId: "TEAM123456", keyId: "KEY1234567", privateKeyPem: privateKey },
      1_700_000_000_000,
    );

    const [encodedHeader, encodedClaims, encodedSig] = jwt.split(".");
    expect(JSON.parse(Buffer.from(encodedHeader, "base64url").toString())).toEqual(
      { alg: "ES256", kid: "KEY1234567" },
    );
    expect(JSON.parse(Buffer.from(encodedClaims, "base64url").toString())).toEqual(
      { iss: "TEAM123456", iat: 1_700_000_000 },
    );

    const verified = crypto.verify(
      "sha256",
      Buffer.from(`${encodedHeader}.${encodedClaims}`, "utf8"),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(encodedSig, "base64url"),
    );
    expect(verified).toBe(true);
  });

  it("routes by environment, blocks cross-environment sends, and classifies APNs responses", async () => {
    const { privateKey } = generateTestEcKeyPair();
    const captured: ApnsHttp2Request[] = [];
    const payload = buildMinimalApnsPayload({
      notificationId: "n1",
      type: "poke",
      actorName: "Sam",
    });

    const sandboxConfig = {
      environment: "sandbox" as const,
      teamId: "TEAM123456",
      keyId: "KEY1234567",
      bundleId: BUNDLE_ID,
      privateKeyPem: privateKey,
    };

    // Environment mismatch must NOT invoke transport
    const mismatch = await sendApnsNotification({
      config: sandboxConfig,
      deviceToken: VALID_TOKEN_A,
      deviceEnvironment: "production",
      payload,
      apnsId: "11111111-1111-5111-8111-111111111111",
      transport: async (req) => {
        captured.push(req);
        return { status: 200, body: "" };
      },
    });
    expect(mismatch).toEqual({ status: "failed", reason: "EnvironmentMismatch" });
    expect(captured).toHaveLength(0);

    // Sandbox send routes to api.sandbox.push.apple.com
    const ok = await sendApnsNotification({
      config: sandboxConfig,
      deviceToken: VALID_TOKEN_A,
      deviceEnvironment: "sandbox",
      payload,
      apnsId: "11111111-1111-5111-8111-111111111111",
      collapseId: "n:n1",
      transport: async (req) => {
        captured.push(req);
        return { status: 200, body: "" };
      },
    });
    expect(ok).toEqual({ status: "sent", httpStatus: 200 });
    expect(captured[0]?.authority).toBe("https://api.sandbox.push.apple.com");
    expect(captured[0]?.path).toBe(`/3/device/${VALID_TOKEN_A}`);
    expect(captured[0]?.headers["apns-topic"]).toBe(BUNDLE_ID);
    expect(captured[0]?.headers["apns-push-type"]).toBe("alert");
    expect(captured[0]?.headers["apns-collapse-id"]).toBe("n:n1");

    // 410 Unregistered -> invalid_token
    const unregistered = await sendApnsNotification({
      config: sandboxConfig,
      deviceToken: VALID_TOKEN_A,
      deviceEnvironment: "sandbox",
      payload,
      apnsId: "11111111-1111-5111-8111-111111111111",
      transport: async () => ({
        status: 410,
        body: JSON.stringify({ reason: "Unregistered" }),
      }),
    });
    expect(unregistered).toEqual({
      status: "invalid_token",
      httpStatus: 410,
      reason: "Unregistered",
    });
  });
});

describe("Convex push mutations, queries, and notification pipeline", () => {
  let t: ReturnType<typeof createTestContext>;

  beforeEach(() => {
    vi.useFakeTimers();
    t = createTestContext();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("enforces user/device ownership, token transfer on account switch, rotation dedup, and signout cleanup", async () => {
    const userAId = await createTestUser(t, {
      email: "a@example.com",
      username: "usera",
      name: "User A",
    });
    const userBId = await createTestUser(t, {
      email: "b@example.com",
      username: "userb",
      name: "User B",
    });

    const asA = t.withIdentity({ subject: "sub-a", email: "a@example.com" });
    const asB = t.withIdentity({ subject: "sub-b", email: "b@example.com" });

    // User A opts in
    await asA.mutation(registerDeviceRef, {
      deviceId: VALID_DEVICE_1,
      token: VALID_TOKEN_A,
      environment: "production",
      bundleId: BUNDLE_ID,
    });

    expect(
      await asA.query(getDeviceStatusRef, {
        deviceId: VALID_DEVICE_1,
        environment: "production",
      }),
    ).toEqual({ registered: true, enabled: true });

    // User B cannot unregister User A's device/token
    const unauthorizedUnreg = await asB.mutation(unregisterDeviceRef, {
      deviceId: VALID_DEVICE_1,
      token: VALID_TOKEN_A,
      environment: "production",
    });
    expect(unauthorizedUnreg).toEqual({ unregistered: 0 });

    // Token rotation on same physical device replaces old token without duplicates
    await asA.mutation(registerDeviceRef, {
      deviceId: VALID_DEVICE_1,
      token: VALID_TOKEN_B,
      environment: "production",
      bundleId: BUNDLE_ID,
    });
    const devicesAfterRotation = await t.run((ctx) =>
      ctx.db.query("pushDevices").collect(),
    );
    expect(devicesAfterRotation).toHaveLength(1);
    expect(devicesAfterRotation[0]?.token).toBe(VALID_TOKEN_B);
    expect(devicesAfterRotation[0]?.userId).toBe(userAId);

    // Account switch on same device transfers ownership from A to B
    await asB.mutation(registerDeviceRef, {
      deviceId: VALID_DEVICE_1,
      token: VALID_TOKEN_B,
      environment: "production",
      bundleId: BUNDLE_ID,
    });
    expect(
      await asA.query(getDeviceStatusRef, {
        deviceId: VALID_DEVICE_1,
        environment: "production",
      }),
    ).toEqual({ registered: false, enabled: false });
    expect(
      await asB.query(getDeviceStatusRef, {
        deviceId: VALID_DEVICE_1,
        environment: "production",
      }),
    ).toEqual({ registered: true, enabled: true });

    const ownedByB = await t.run((ctx) =>
      ctx.db.query("pushDevices").collect(),
    );
    expect(ownedByB).toHaveLength(1);
    expect(ownedByB[0]?.userId).toBe(userBId);

    // Signout cleanup by User B deletes the registration
    const signoutRes = await asB.mutation(unregisterDeviceRef, {
      deviceId: VALID_DEVICE_1,
      token: VALID_TOKEN_B,
      environment: "production",
    });
    expect(signoutRes).toEqual({ unregistered: 1 });
    expect(
      await asB.query(getDeviceStatusRef, {
        deviceId: VALID_DEVICE_1,
        environment: "production",
      }),
    ).toEqual({ registered: false, enabled: false });
  });

  it("isolates sandbox vs production and bundleId in getDeliveryContext", async () => {
    const recipientId = await createTestUser(t, {
      email: "recipient@example.com",
      username: "recipient",
      name: "Recipient",
    });
    const actorId = await createTestUser(t, {
      email: "actor@example.com",
      username: "actor",
      name: "Actor",
    });

    const asRecipient = t.withIdentity({
      subject: "sub-r",
      email: "recipient@example.com",
    });

    await asRecipient.mutation(registerDeviceRef, {
      deviceId: VALID_DEVICE_1,
      token: VALID_TOKEN_A,
      environment: "sandbox",
      bundleId: BUNDLE_ID,
    });
    await asRecipient.mutation(registerDeviceRef, {
      deviceId: VALID_DEVICE_2,
      token: VALID_TOKEN_B,
      environment: "production",
      bundleId: BUNDLE_ID,
    });

    const notificationId = await t.run(async (ctx) => {
      return await ctx.db.insert("notifications", {
        userId: recipientId,
        actorId,
        type: "poke",
        data: { challengeId: "chal_1" },
        createdAt: Date.now(),
      });
    });

    const sandboxCtx = await t.query(getDeliveryContextRef, {
      notificationId,
      environment: "sandbox",
      bundleId: BUNDLE_ID,
    });
    expect(sandboxCtx?.devices).toHaveLength(1);
    expect(sandboxCtx?.devices[0]?.token).toBe(VALID_TOKEN_A);

    const prodCtx = await t.query(getDeliveryContextRef, {
      notificationId,
      environment: "production",
      bundleId: BUNDLE_ID,
    });
    expect(prodCtx?.devices).toHaveLength(1);
    expect(prodCtx?.devices[0]?.token).toBe(VALID_TOKEN_B);

    const wrongBundleCtx = await t.query(getDeliveryContextRef, {
      notificationId,
      environment: "production",
      bundleId: "com.other.app",
    });
    expect(wrongBundleCtx).toBeNull();
  });

  it("prevents duplicate sends via claimDelivery and disables invalid tokens", async () => {
    const recipientId = await createTestUser(t, {
      email: "r2@example.com",
      username: "r2",
    });
    const actorId = await createTestUser(t, {
      email: "a2@example.com",
      username: "a2",
    });
    const asRecipient = t.withIdentity({
      subject: "sub-r2",
      email: "r2@example.com",
    });

    await asRecipient.mutation(registerDeviceRef, {
      deviceId: VALID_DEVICE_1,
      token: VALID_TOKEN_A,
      environment: "sandbox",
      bundleId: BUNDLE_ID,
    });

    const [device] = await t.run((ctx) =>
      ctx.db.query("pushDevices").collect(),
    );
    const notificationId = await t.run((ctx) =>
      ctx.db.insert("notifications", {
        userId: recipientId,
        actorId,
        type: "like",
        createdAt: Date.now(),
      }),
    );

    const apnsId = await deterministicApnsUuid(
      `${String(notificationId)}:${String(device._id)}`,
    );

    const firstClaim = await t.mutation(claimDeliveryRef, {
      notificationId,
      deviceId: device._id,
      userId: recipientId,
      environment: "sandbox",
      apnsId,
    });
    expect(firstClaim.claimed).toBe(true);

    // Second claim for same (notificationId, deviceId) is rejected
    const secondClaim = await t.mutation(claimDeliveryRef, {
      notificationId,
      deviceId: device._id,
      userId: recipientId,
      environment: "sandbox",
      apnsId,
    });
    expect(secondClaim).toEqual({ claimed: false });

    // Permanent APNs token error disables device automatically
    if (firstClaim.claimed) {
      await t.mutation(recordDeliveryResultRef, {
        deliveryId: firstClaim.deliveryId,
        deviceId: device._id,
        status: "invalid_token",
        httpStatus: 410,
        apnsReason: "Unregistered",
      });
    }

    const updatedDevice = await t.run((ctx) => ctx.db.get(device._id));
    expect(updatedDevice?.enabled).toBe(false);
    expect(updatedDevice?.disabledReason).toBe("Unregistered");
  });

  it("hooks insertNotification to schedule push only for opted-in users and stays inert without APNs config", async () => {
    const recipientId = await createTestUser(t, {
      email: "hook@example.com",
      username: "hookuser",
    });
    const actorId = await createTestUser(t, {
      email: "hookactor@example.com",
      username: "hookactor",
    });

    // Without any push device, scheduler is NOT invoked
    const runAfterMock = vi.fn().mockResolvedValue(undefined);
    await t.run(async (ctx) => {
      await insertNotification(
        { db: ctx.db, scheduler: { runAfter: runAfterMock } },
        {
          userId: recipientId,
          actorId,
          type: "like",
          data: { activityId: "act_1" },
          createdAt: Date.now(),
        },
      );
    });
    expect(runAfterMock).not.toHaveBeenCalled();

    // Opt in recipient
    const asRecipient = t.withIdentity({
      subject: "sub-hook",
      email: "hook@example.com",
    });
    await asRecipient.mutation(registerDeviceRef, {
      deviceId: VALID_DEVICE_1,
      token: VALID_TOKEN_A,
      environment: "sandbox",
      bundleId: BUNDLE_ID,
    });

    vi.stubEnv("APNS_ENVIRONMENT", "");
    await t.run(async (ctx) => {
      await insertNotification(
        { db: ctx.db, scheduler: { runAfter: runAfterMock } },
        { userId: recipientId, actorId, type: "like", data: { activityId: "unconfigured" }, createdAt: Date.now() },
      );
    });
    expect(runAfterMock).not.toHaveBeenCalled();

    vi.stubEnv("APNS_ENVIRONMENT", "sandbox");
    vi.stubEnv("APNS_TEAM_ID", "ABCDE12345");
    vi.stubEnv("APNS_KEY_ID", "12345ABCDE");
    vi.stubEnv("APNS_BUNDLE_ID", BUNDLE_ID);
    vi.stubEnv("APNS_PRIVATE_KEY", generateTestEcKeyPair().privateKey);
    // Now insertNotification schedules push delivery once
    let insertedId: Id<"notifications"> | null = null;
    await t.run(async (ctx) => {
      insertedId = await insertNotification(
        { db: ctx.db, scheduler: { runAfter: runAfterMock } },
        {
          userId: recipientId,
          actorId,
          type: "comment",
          data: { activityId: "act_2" },
          createdAt: Date.now(),
        },
      );
      // Duplicate within rollup window should NOT schedule a second push
      await insertNotification(
        { db: ctx.db, scheduler: { runAfter: runAfterMock } },
        {
          userId: recipientId,
          actorId,
          type: "comment",
          data: { activityId: "act_2" },
          createdAt: Date.now() + 1000,
        },
      );
    });

    expect(insertedId).not.toBeNull();
    expect(runAfterMock).toHaveBeenCalledTimes(1);

    // Running deliverNotification action without APNs env vars is completely inert
    const prevEnv = process.env.APNS_ENVIRONMENT;
    delete process.env.APNS_ENVIRONMENT;
    try {
      const actionResult = await t.action(deliverNotificationRef, {
        notificationId: insertedId!,
      });
      expect(actionResult).toEqual({
        status: "unconfigured",
        sent: 0,
        skipped: 0,
        failed: 0,
      });
    } finally {
      if (prevEnv !== undefined) process.env.APNS_ENVIRONMENT = prevEnv;
    }
  });
});

describe("Next.js /api/v1/push route", () => {
  const mockGetCurrentUser = vi.fn();
  const mockFetchAuthMutation = vi.fn();
  const mockFetchAuthQuery = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    mockGetCurrentUser.mockReset();
    mockFetchAuthMutation.mockReset();
    mockFetchAuthQuery.mockReset();

    vi.doMock("@/lib/auth", () => ({
      getCurrentUser: mockGetCurrentUser,
    }));
    vi.doMock("@/lib/server-auth", () => ({
      fetchAuthMutation: mockFetchAuthMutation,
      fetchAuthQuery: mockFetchAuthQuery,
    }));
  });

  afterEach(() => {
    vi.doUnmock("@/lib/auth");
    vi.doUnmock("@/lib/server-auth");
  });

  it("enforces content-type, origin, schema validation, and auth", async () => {
    const { POST, GET } = await import("@/app/api/v1/push/route");

    // Non-JSON -> 415
    const r415 = await POST(
      new Request("https://www.march.fit/api/v1/push", {
        method: "POST",
        body: "plain",
      }),
    );
    expect(r415.status).toBe(415);

    // Cross-origin -> 403
    const r403 = await POST(
      new Request("https://www.march.fit/api/v1/push", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example.com",
        },
        body: JSON.stringify({
          action: "status",
          deviceId: VALID_DEVICE_1,
        }),
      }),
    );
    expect(r403.status).toBe(403);

    // Unregister without deviceId or token -> 400
    const r400 = await POST(
      new Request("https://www.march.fit/api/v1/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "unregister" }),
      }),
    );
    expect(r400.status).toBe(400);

    // Unauthenticated -> 401
    mockGetCurrentUser.mockResolvedValue(null);
    const r401 = await POST(
      new Request("https://www.march.fit/api/v1/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "register",
          deviceId: VALID_DEVICE_1,
          token: VALID_TOKEN_A,
          environment: "sandbox",
          bundleId: BUNDLE_ID,
        }),
      }),
    );
    expect(r401.status).toBe(401);

    // Authenticated register -> 200 with private, no-store
    mockGetCurrentUser.mockResolvedValue({ _id: "u1" });
    mockFetchAuthMutation.mockResolvedValue({
      registered: true,
      enabled: true,
      environment: "sandbox",
    });
    const r200 = await POST(
      new Request("https://www.march.fit/api/v1/push", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://www.march.fit",
        },
        body: JSON.stringify({
          action: "register",
          deviceId: VALID_DEVICE_1,
          token: VALID_TOKEN_A,
          environment: "sandbox",
          bundleId: BUNDLE_ID,
        }),
      }),
    );
    expect(r200.status).toBe(200);
    expect(r200.headers.get("cache-control")).toBe("private, no-store");
    expect(await r200.json()).toEqual({
      registered: true,
      enabled: true,
      environment: "sandbox",
    });

    // Authenticated GET status -> 200
    mockFetchAuthQuery.mockResolvedValue({ registered: true, enabled: true });
    const g200 = await GET(
      new Request(
        `https://www.march.fit/api/v1/push?deviceId=${VALID_DEVICE_1}&environment=sandbox`,
      ),
    );
    expect(g200.status).toBe(200);
    expect(await g200.json()).toEqual({ registered: true, enabled: true });
  });
});
