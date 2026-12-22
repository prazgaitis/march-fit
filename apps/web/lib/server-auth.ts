import "server-only";

import { convexBetterAuthNextJs } from "@convex-dev/better-auth/nextjs";
import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";
import { FunctionReference, OptionalRestArgs } from "convex/server";
import { Preloaded } from "convex/react";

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

/**
 * Without a session cookie or bearer token Convex can only answer 401, so skip
 * the request. Uptime checks and crawlers hit public pages around the clock.
 */
async function hasCredentials() {
  const requestHeaders = await headers();
  return (
    requestHeaders.has("authorization") ||
    getSessionCookie(new Headers(requestHeaders)) !== null
  );
}

export async function getToken() {
  if (!(await hasCredentials())) return undefined;
  return getBetterAuthUtils().getToken();
}

export async function isAuthenticated() {
  return Boolean(await getToken());
}

export async function preloadAuthQuery<Query extends FunctionReference<"query">>(
  query: Query,
  ...args: OptionalRestArgs<Query>
): Promise<Preloaded<Query>> {
  return getBetterAuthUtils().preloadAuthQuery(query, ...args);
}

export async function fetchAuthQuery<T>(query: any, args: Record<string, unknown>): Promise<T> {
  return getBetterAuthUtils().fetchAuthQuery(query, args);
}

export async function fetchAuthMutation<T>(mutation: any, args: Record<string, unknown>): Promise<T> {
  return getBetterAuthUtils().fetchAuthMutation(mutation, args);
}

export async function fetchAuthAction<T>(action: any, args: Record<string, unknown>): Promise<T> {
  return getBetterAuthUtils().fetchAuthAction(action, args);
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
