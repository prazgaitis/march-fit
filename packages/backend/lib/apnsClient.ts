"use node";

import crypto from "node:crypto";
import http2 from "node:http2";
import {
  APNS_HOSTS,
  type ApnsConfig,
  type ApnsEnvironment,
  type MinimalApnsPayload,
  isPermanentApnsTokenError,
} from "./push";

/** Apple requires provider JWTs to be refreshed at least every 60 minutes. */
const JWT_CACHE_TTL_MS = 45 * 60 * 1000;
const APNS_REQUEST_TIMEOUT_MS = 10_000;

interface CachedJwt {
  cacheKey: string;
  token: string;
  issuedAtMs: number;
}

let cachedJwt: CachedJwt | null = null;

export interface ApnsHttp2Request {
  authority: string;
  path: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}

export interface ApnsHttp2Response {
  status: number;
  body: string;
}

export type ApnsTransport = (
  request: ApnsHttp2Request,
) => Promise<ApnsHttp2Response>;

export interface ApnsSendInput {
  config: ApnsConfig;
  deviceToken: string;
  deviceEnvironment: ApnsEnvironment;
  payload: MinimalApnsPayload;
  apnsId: string;
  collapseId?: string;
  transport?: ApnsTransport;
  nowMs?: number;
}

export interface ApnsSendResult {
  status: "sent" | "invalid_token" | "failed";
  httpStatus?: number;
  reason?: string;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64url");
}

/**
 * Sign an ES256 APNs Provider Authentication JWT using Node's `node:crypto`.
 * Uses IEEE P1363 signature encoding (raw r || s, 64 bytes) required by RFC 7515 ES256.
 */
export function signApnsJwt(
  config: Pick<ApnsConfig, "teamId" | "keyId" | "privateKeyPem">,
  nowMs: number = Date.now(),
): string {
  const iat = Math.floor(nowMs / 1000);
  const header = base64UrlEncode(
    JSON.stringify({ alg: "ES256", kid: config.keyId }),
  );
  const claims = base64UrlEncode(
    JSON.stringify({ iss: config.teamId, iat }),
  );
  const signingInput = `${header}.${claims}`;

  const privateKey = crypto.createPrivateKey({
    key: config.privateKeyPem,
    format: "pem",
  });

  const signature = crypto.sign("sha256", Buffer.from(signingInput, "utf8"), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  });

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

/**
 * Get a cached APNs provider JWT (refreshed every 45 minutes).
 */
export function getApnsJwt(
  config: Pick<ApnsConfig, "teamId" | "keyId" | "privateKeyPem">,
  nowMs: number = Date.now(),
): string {
  const keyFingerprint = crypto
    .createHash("sha256")
    .update(config.privateKeyPem)
    .digest("hex")
    .slice(0, 16);
  const cacheKey = `${config.teamId}:${config.keyId}:${keyFingerprint}`;

  if (
    cachedJwt &&
    cachedJwt.cacheKey === cacheKey &&
    nowMs - cachedJwt.issuedAtMs < JWT_CACHE_TTL_MS
  ) {
    return cachedJwt.token;
  }

  const token = signApnsJwt(config, nowMs);
  cachedJwt = { cacheKey, token, issuedAtMs: nowMs };
  return token;
}

/** Clear cached provider JWT (useful for tests or key rotation). */
export function resetApnsJwtCache(): void {
  cachedJwt = null;
}

/**
 * Default HTTP/2 transport backed by Node's built-in `node:http2`.
 */
export const defaultApnsTransport: ApnsTransport = (req) => {
  return new Promise((resolve, reject) => {
    const client = http2.connect(req.authority);
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      client.close();
      fn();
    };

    client.on("error", (err) => {
      finish(() => reject(err));
    });

    const stream = client.request({
      ":method": "POST",
      ":path": req.path,
      ...req.headers,
    });

    stream.setEncoding("utf8");
    stream.setTimeout(req.timeoutMs, () => {
      stream.close(http2.constants.NGHTTP2_CANCEL);
      finish(() => reject(new Error("APNs request timed out")));
    });

    let status = 0;
    let body = "";

    stream.on("response", (headers) => {
      const rawStatus = headers[":status"];
      status = typeof rawStatus === "number" ? rawStatus : Number(rawStatus ?? 0);
    });

    stream.on("data", (chunk: string) => {
      body += chunk;
    });

    stream.on("error", (err) => {
      finish(() => reject(err));
    });

    stream.on("end", () => {
      finish(() => resolve({ status, body }));
    });

    stream.end(req.body);
  });
};

/**
 * Send a single minimal APNs notification over HTTP/2.
 * Strictly enforces environment isolation between device and server config.
 */
export async function sendApnsNotification(
  input: ApnsSendInput,
): Promise<ApnsSendResult> {
  // Hard environment isolation guard: never cross sandbox <-> production.
  if (input.deviceEnvironment !== input.config.environment) {
    return {
      status: "failed",
      reason: "EnvironmentMismatch",
    };
  }

  const jwt = getApnsJwt(input.config, input.nowMs);
  const authority = APNS_HOSTS[input.config.environment];
  const headers: Record<string, string> = {
    authorization: `bearer ${jwt}`,
    "apns-topic": input.config.bundleId,
    "apns-push-type": "alert",
    "apns-priority": "10",
    "apns-id": input.apnsId,
    "content-type": "application/json",
  };

  if (input.collapseId) {
    headers["apns-collapse-id"] = input.collapseId;
  }

  const transport = input.transport ?? defaultApnsTransport;

  try {
    const response = await transport({
      authority,
      path: `/3/device/${input.deviceToken}`,
      headers,
      body: JSON.stringify(input.payload),
      timeoutMs: APNS_REQUEST_TIMEOUT_MS,
    });

    if (response.status === 200) {
      return { status: "sent", httpStatus: 200 };
    }

    let reason: string | undefined;
    if (response.body) {
      try {
        const parsed = JSON.parse(response.body) as { reason?: unknown };
        if (typeof parsed.reason === "string") {
          reason = parsed.reason;
        }
      } catch {
        // Ignore non-JSON error bodies
      }
    }

    if (isPermanentApnsTokenError(response.status, reason)) {
      return {
        status: "invalid_token",
        httpStatus: response.status,
        reason,
      };
    }

    return {
      status: "failed",
      httpStatus: response.status,
      reason,
    };
  } catch (error) {
    return {
      status: "failed",
      reason: error instanceof Error ? error.name : "TransportError",
    };
  }
}
