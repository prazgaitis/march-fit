import crypto from "crypto";

export const STRAVA_IOS_CALLBACK_SCHEME = "marchfit";
export const STRAVA_IOS_CALLBACK_URL = `${STRAVA_IOS_CALLBACK_SCHEME}://strava/callback`;
const STATE_TTL_MS = 10 * 60 * 1000;
const KEY_DOMAIN = "marchfit:ios-strava-oauth-state:v1:";

export interface VerifiedStravaState {
  userId: string;
  nonce: string;
  exp: number;
}

function deriveSigningKey(): Buffer | null {
  const secret = process.env.STRAVA_CLIENT_SECRET;
  if (!secret) return null;
  return crypto
    .createHash("sha256")
    .update(KEY_DOMAIN)
    .update(secret)
    .digest();
}

export function createStravaOAuthState(
  userId: string,
  now = Date.now(),
): string | null {
  const key = deriveSigningKey();
  if (!key) return null;

  const payload = {
    v: 1,
    uid: userId,
    nonce: crypto.randomBytes(24).toString("base64url"),
    exp: now + STATE_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const signature = crypto
    .createHmac("sha256", key)
    .update(encodedPayload)
    .digest("base64url");

  return `${encodedPayload}.${signature}`;
}

export function verifyStravaOAuthState(
  state: string | null | undefined,
  now = Date.now(),
): VerifiedStravaState | null {
  if (!state || state.length > 512) return null;
  const key = deriveSigningKey();
  if (!key) return null;

  const dot = state.indexOf(".");
  if (dot <= 0 || dot !== state.lastIndexOf(".")) return null;

  const encodedPayload = state.slice(0, dot);
  const providedSignature = state.slice(dot + 1);
  if (!providedSignature) return null;

  const expectedSignature = crypto
    .createHmac("sha256", key)
    .update(encodedPayload)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSignature, "utf8");
  const expectedBuf = Buffer.from(expectedSignature, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as Partial<{ v: number; uid: string; nonce: string; exp: number }>;
    if (
      parsed.v !== 1 ||
      typeof parsed.uid !== "string" ||
      parsed.uid.length === 0 ||
      typeof parsed.nonce !== "string" ||
      parsed.nonce.length < 16 ||
      typeof parsed.exp !== "number" ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= now
    ) {
      return null;
    }
    return {
      userId: parsed.uid,
      nonce: parsed.nonce,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}
