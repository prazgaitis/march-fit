import "server-only";

import { convexBetterAuthNextJs } from "@convex-dev/better-auth/nextjs";
import { getSessionCookie } from "better-auth/cookies";
import { ConvexHttpClient } from "convex/browser";
import { preloadQuery } from "convex/nextjs";
import { Preloaded } from "convex/react";
import type {
  FunctionArgs,
  FunctionReference,
  FunctionReturnType,
  OptionalRestArgs,
} from "convex/server";
import { cookies, headers } from "next/headers";

import { api } from "@repo/backend";
import { rebuildResponse } from "./rebuild-response";
import { getServerConvexSiteUrl, getServerConvexUrl } from "./server-convex-env";

type AuthUser = {
  id: string;
  email?: string | null;
  name?: string | null;
  image?: string | null;
};

type ServerAuthResult = {
  userId: string | null;
  convexToken: string | null;
  user: AuthUser | null;
};

// Lazy initialization to avoid build-time errors when env vars aren't available
let _betterAuthUtils: ReturnType<typeof convexBetterAuthNextJs> | null = null;

function getBetterAuthUtils() {
  if (!_betterAuthUtils) {
    _betterAuthUtils = convexBetterAuthNextJs({
      convexUrl: getServerConvexUrl(),
      convexSiteUrl: getServerConvexSiteUrl(),
    });
  }
  return _betterAuthUtils;
}

function getRequestPath(req: Request): string {
  try {
    return new URL(req.url).pathname;
  } catch {
    return "<invalid-url>";
  }
}

/**
 * Auth proxy handler that forwards requests to the Convex site URL.
 *
 * Two critical constraints on Vercel:
 * 1. Node 25+: `new Request(url, originalRequest)` crashes ("expected non-null
 *    body source") so we read the body explicitly via arrayBuffer().
 * 2. Warm instances: Returning the raw undici fetch() Response causes Next.js
 *    to return 500 with empty body on warm serverless instances. We must
 *    reconstruct a new global Response from the upstream data.
 */
function proxyHandler(method: "GET" | "POST") {
  return async (req: Request): Promise<Response> => {
    const path = getRequestPath(req);
    try {
      const siteUrl = getServerConvexSiteUrl();

      const requestUrl = new URL(req.url);
      const targetUrl = `${siteUrl}${requestUrl.pathname}${requestUrl.search}`;

      const body = method === "POST" ? await req.arrayBuffer() : undefined;

      const headers = new Headers(req.headers);
      headers.set("accept-encoding", "identity");
      headers.set("host", new URL(siteUrl).host);

      const upstream = await fetch(targetUrl, {
        method,
        headers,
        body,
        redirect: "manual",
      });

      return rebuildResponse(upstream);
    } catch (error) {
      console.error(`[server-auth] ${method} proxy threw`, {
        path,
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      });
      return Response.json({ error: "Internal server error" }, { status: 500 });
    }
  };
}

export const betterAuthHandler = {
  GET: proxyHandler("GET"),
  POST: proxyHandler("POST"),
};

type RequestToken = { fromCookie: boolean; token: Promise<string | undefined> };

const SESSION_COOKIE = "better-auth.session_token";
const TOKEN_COOKIE = "better-auth.convex_jwt";
const SECURE_PREFIX = "__Secure-";
const MIN_TOKEN_LIFETIME_SECONDS = 60;

// Keyed by the request's headers, so a token is never shared between requests.
const requestTokens = new WeakMap<object, RequestToken>();

function secondsUntilExpiry(token: string): number {
  try {
    const payload = Buffer.from(token.split(".")[1] ?? "", "base64url");
    const { exp } = JSON.parse(payload.toString("utf8"));
    return typeof exp === "number" ? exp - Math.floor(Date.now() / 1000) : 0;
  } catch {
    return 0;
  }
}

/** The token set at sign-in. Convex checks its signature on every call. */
function readCookieToken(requestHeaders: Headers): string | undefined {
  if (requestHeaders.has("authorization")) return undefined;
  if (!getSessionCookie(requestHeaders)) return undefined;
  const token = getSessionCookie(requestHeaders, { cookieName: "convex_jwt" });
  return token && secondsUntilExpiry(token) > MIN_TOKEN_LIFETIME_SECONDS
    ? token
    : undefined;
}

/**
 * Browsers renew the token cookie through /get-session, but the iOS app only
 * calls API routes. Renewing it here covers both.
 */
async function saveCookieToken(requestHeaders: Headers, token: string) {
  if (requestHeaders.has("authorization")) return;
  const maxAge = secondsUntilExpiry(token);
  if (maxAge <= 0) return;
  const cookieStore = await cookies();
  const secure = cookieStore.has(`${SECURE_PREFIX}${SESSION_COOKIE}`);
  try {
    cookieStore.set(`${secure ? SECURE_PREFIX : ""}${TOKEN_COOKIE}`, token, {
      httpOnly: true,
      maxAge,
      path: "/",
      sameSite: "lax",
      secure,
    });
  } catch {
    // Server components can't set cookies.
  }
}

async function fetchToken(requestHeaders: Headers) {
  // Without credentials Convex can only answer 401, so skip the request.
  // Uptime checks and crawlers hit public pages around the clock.
  if (
    !requestHeaders.has("authorization") &&
    !getSessionCookie(requestHeaders)
  ) {
    return undefined;
  }
  const token = await getBetterAuthUtils().getToken();
  if (token) await saveCookieToken(requestHeaders, token);
  return token;
}

async function getRequestToken(cookieRejected = false): Promise<RequestToken> {
  const key = await headers();
  const existing = requestTokens.get(key);
  if (existing && !(cookieRejected && existing.fromCookie)) return existing;

  const requestHeaders = new Headers(key);
  const cookieToken = cookieRejected
    ? undefined
    : readCookieToken(requestHeaders);
  const next = cookieToken
    ? { fromCookie: true, token: Promise.resolve(cookieToken) }
    : { fromCookie: false, token: fetchToken(requestHeaders) };
  requestTokens.set(key, next);
  return next;
}

/**
 * Convex answers 401 before running a function, so resending with a fresh token
 * can't apply a mutation twice. Function errors use other statuses and are
 * never retried.
 */
async function getAuthClient() {
  const { fromCookie, token } = await getRequestToken();
  const client = new ConvexHttpClient(getServerConvexUrl(), {
    fetch: async (input, init) => {
      const response = await fetch(input, { ...init, cache: "no-store" });
      if (response.status !== 401 || !fromCookie) return response;

      const freshToken = await (await getRequestToken(true)).token;
      if (!freshToken) return response;
      const retryHeaders = new Headers(init?.headers);
      retryHeaders.set("Authorization", `Bearer ${freshToken}`);
      return fetch(input, { ...init, headers: retryHeaders, cache: "no-store" });
    },
  });
  const value = await token;
  if (value) client.setAuth(value);
  return client;
}

export async function getToken() {
  return (await getRequestToken()).token;
}

export async function isAuthenticated() {
  return Boolean(await getToken());
}

export async function preloadAuthQuery<Query extends FunctionReference<"query">>(
  query: Query,
  ...args: OptionalRestArgs<Query>
): Promise<Preloaded<Query>> {
  const load = async ({ token }: RequestToken) =>
    preloadQuery(query, args[0] ?? {}, {
      token: await token,
      url: getServerConvexUrl(),
    });
  const current = await getRequestToken();
  try {
    return await load(current);
  } catch (error) {
    // Queries have no side effects, so any failure is safe to retry.
    if (!current.fromCookie) throw error;
    return load(await getRequestToken(true));
  }
}

export function fetchAuthQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query>,
): Promise<FunctionReturnType<Query>>;
export function fetchAuthQuery<T>(query: any, args: Record<string, unknown>): Promise<T>;
export async function fetchAuthQuery(query: any, args: Record<string, unknown>): Promise<unknown> {
  return (await getAuthClient()).query(query, args);
}

export async function fetchAuthMutation<T>(mutation: any, args: Record<string, unknown>): Promise<T> {
  return (await getAuthClient()).mutation(mutation, args);
}

export async function fetchAuthAction<T>(action: any, args: Record<string, unknown>): Promise<T> {
  return (await getAuthClient()).action(action, args);
}

export async function getServerAuth(): Promise<ServerAuthResult> {
  // Parallelize token + auth check instead of sequential calls
  const [token, authenticated] = await Promise.all([
    getToken(),
    isAuthenticated(),
  ]);

  if (!authenticated || !token) {
    return {
      userId: null,
      convexToken: token ?? null,
      user: null,
    };
  }

  try {
    let user = await fetchAuthQuery<{
      _id: string;
      email: string;
      name?: string;
      avatarUrl?: string;
    } | null>(api.queries.users.current, {});

    if (!user) {
      user = await fetchAuthMutation(api.mutations.users.ensureCurrent, {});
    }

    if (user) {
      return {
        userId: user._id,
        convexToken: token ?? null,
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
          image: user.avatarUrl,
        },
      };
    }
  } catch (error) {
    console.error("[server-auth] getServerAuth failed:", error);
  }

  return {
    userId: null,
    convexToken: token ?? null,
    user: null,
  };
}
