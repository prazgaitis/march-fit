import { makeFunctionReference } from "convex/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { mobileJson } from "@/lib/home/http";
import { fetchAuthMutation, fetchAuthQuery } from "@/lib/server-auth";

const environmentSchema = z.enum(["sandbox", "production"]);
const deviceIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9._:-]{8,128}$/);
const apnsTokenSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{64,200}$/);
const bundleIdSchema = z
  .string()
  .trim()
  .max(128)
  .regex(/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/);

const pushCommandSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("register"),
    deviceId: deviceIdSchema,
    token: apnsTokenSchema,
    environment: environmentSchema,
    bundleId: bundleIdSchema,
  }),
  z.object({
    action: z.literal("unregister"),
    deviceId: deviceIdSchema.optional(),
    token: apnsTokenSchema.optional(),
    environment: environmentSchema.optional(),
  }),
  z.object({
    action: z.literal("status"),
    deviceId: deviceIdSchema.optional(),
    token: apnsTokenSchema.optional(),
    environment: environmentSchema.optional(),
  }),
]);

const registerDeviceRef = makeFunctionReference<
  "mutation",
  {
    deviceId: string;
    token: string;
    environment: "sandbox" | "production";
    bundleId: string;
  },
  { registered: boolean; enabled: boolean; environment: "sandbox" | "production" }
>("mutations/push:registerDevice");

const unregisterDeviceRef = makeFunctionReference<
  "mutation",
  {
    deviceId?: string;
    token?: string;
    environment?: "sandbox" | "production";
  },
  { unregistered: number }
>("mutations/push:unregisterDevice");

const getDeviceStatusRef = makeFunctionReference<
  "query",
  {
    deviceId?: string;
    token?: string;
    environment?: "sandbox" | "production";
  },
  { registered: boolean; enabled: boolean }
>("queries/push:getDeviceStatus");

const reject = (status = 400) => new Response(null, { status });

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const rawDeviceId = params.get("deviceId") ?? undefined;
  const rawEnvironment = params.get("environment") ?? undefined;

  const deviceId = rawDeviceId ? deviceIdSchema.safeParse(rawDeviceId) : null;
  if (deviceId && !deviceId.success) return reject(400);

  const environment = rawEnvironment
    ? environmentSchema.safeParse(rawEnvironment)
    : null;
  if (environment && !environment.success) return reject(400);

  try {
    const viewer = await getCurrentUser(true);
    if (!viewer) return reject(401);

    const status = await fetchAuthQuery(getDeviceStatusRef, {
      deviceId: deviceId?.data,
      environment: environment?.data,
    });

    return mobileJson(status);
  } catch (error) {
    console.error("[push] status GET failed", {
      errorType: error instanceof Error ? error.name : "unknown",
    });
    return reject(503);
  }
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return reject(415);
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return reject(403);
  }

  const parsed = pushCommandSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) return reject(400);

  const cmd = parsed.data;
  if (cmd.action === "unregister" && !cmd.deviceId && !cmd.token) {
    return reject(400);
  }

  try {
    const viewer = await getCurrentUser(true);
    if (!viewer) return reject(401);

    switch (cmd.action) {
      case "register":
        return mobileJson(
          await fetchAuthMutation(registerDeviceRef, {
            deviceId: cmd.deviceId,
            token: cmd.token,
            environment: cmd.environment,
            bundleId: cmd.bundleId,
          }),
        );
      case "unregister":
        return mobileJson(
          await fetchAuthMutation(unregisterDeviceRef, {
            deviceId: cmd.deviceId,
            token: cmd.token,
            environment: cmd.environment,
          }),
        );
      case "status":
        return mobileJson(
          await fetchAuthQuery(getDeviceStatusRef, {
            deviceId: cmd.deviceId,
            token: cmd.token,
            environment: cmd.environment,
          }),
        );
    }
  } catch (error) {
    console.error("[push] POST failed", {
      action: cmd.action,
      errorType: error instanceof Error ? error.name : "unknown",
    });
    return reject(503);
  }
}
