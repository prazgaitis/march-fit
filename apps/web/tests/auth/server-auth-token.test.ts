import { makeFunctionReference } from "convex/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const upstreamGetToken = vi.fn();
const setCookie = vi.fn();
const convexFetch = vi.fn();
let requestHeaders = new Headers();

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders,
  cookies: async () => ({
    has: (name: string) =>
      (requestHeaders.get("cookie") ?? "").split("; ").some((c) => c.startsWith(`${name}=`)),
    set: setCookie,
  }),
}));
vi.mock("@convex-dev/better-auth/nextjs", () => ({
  convexBetterAuthNextJs: () => ({ getToken: upstreamGetToken }),
}));
vi.mock("@/lib/server-convex-env", () => ({
  getServerConvexUrl: () => "https://test.convex.cloud",
  getServerConvexSiteUrl: () => "https://test.convex.site",
}));

import {
  fetchAuthAction,
  fetchAuthMutation,
  fetchAuthQuery,
  getToken,
  isAuthenticated,
  preloadAuthQuery,
} from "@/lib/server-auth";

const query = makeFunctionReference<"query">("things:list");
const mutation = makeFunctionReference<"mutation">("things:add");
const action = makeFunctionReference<"action">("things:run");

function jwt(name: string, secondsLeft: number) {
  const exp = Math.floor(Date.now() / 1000) + secondsLeft;
  return `h.${Buffer.from(JSON.stringify({ name, exp })).toString("base64url")}.s`;
}
function signedIn(token?: string, prefix = "__Secure-") {
  requestHeaders = new Headers({
    cookie:
      `${prefix}better-auth.session_token=abc` +
      (token ? `; ${prefix}better-auth.convex_jwt=${token}` : ""),
  });
}
const success = (value: unknown = null) =>
  Response.json({ status: "success", value, logLines: [] });
const rejected = () =>
  Response.json({ code: "InvalidAuthHeader", message: "bad" }, { status: 401 });
const sentTokens = () =>
  convexFetch.mock.calls.map(([, init]) =>
    new Headers(init.headers).get("authorization"),
  );

describe("server token", () => {
  let fresh: string;
  beforeEach(() => {
    fresh = jwt("fresh", 3600);
    upstreamGetToken.mockReset().mockImplementation(async () => fresh);
    setCookie.mockReset();
    convexFetch.mockReset().mockImplementation(async () => success());
    vi.stubGlobal("fetch", convexFetch);
  });

  test("anonymous requests never ask for a token", async () => {
    requestHeaders = new Headers({ cookie: "theme=dark" });
    expect(await getToken()).toBeUndefined();
    expect(await isAuthenticated()).toBe(false);
    expect(upstreamGetToken).not.toHaveBeenCalled();
  });

  test.each(["", "__Secure-"])("reuses the %s cookie token", async (prefix) => {
    const token = jwt("cookie", 1800);
    signedIn(token, prefix);
    expect(await getToken()).toBe(token);
    await fetchAuthQuery(query, {});
    expect(sentTokens()).toEqual([`Bearer ${token}`]);
    expect(upstreamGetToken).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
  });

  test.each([
    ["missing", () => undefined],
    ["expired", () => jwt("old", -5)],
    ["about to expire", () => jwt("old", 30)],
    ["malformed", () => "nope"],
  ])("renews a %s token once per request", async (_name, token) => {
    signedIn(token());
    await Promise.all([getToken(), fetchAuthQuery(query, {}), fetchAuthMutation(mutation, {})]);
    expect(upstreamGetToken).toHaveBeenCalledTimes(1);
    expect(sentTokens()).toEqual([`Bearer ${fresh}`, `Bearer ${fresh}`]);
    expect(setCookie).toHaveBeenCalledTimes(1);
    const [name, value, options] = setCookie.mock.calls[0];
    expect([name, value]).toEqual(["__Secure-better-auth.convex_jwt", fresh]);
    expect(options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    expect(options.maxAge).toBeGreaterThan(3590);
    expect(options.maxAge).toBeLessThanOrEqual(3600);
  });

  test("a token cookie without a session is ignored", async () => {
    requestHeaders = new Headers({
      cookie: `__Secure-better-auth.convex_jwt=${jwt("cookie", 1800)}`,
    });
    expect(await getToken()).toBeUndefined();
  });

  test("a bearer token wins over cookies and is not saved", async () => {
    signedIn(jwt("cookie", 1800));
    requestHeaders.set("authorization", "Bearer abc");
    expect(await getToken()).toBe(fresh);
    expect(setCookie).not.toHaveBeenCalled();
  });

  test("each request reads its own token", async () => {
    const [a, b] = [jwt("a", 1800), jwt("b", 1800)];
    signedIn(a);
    expect(await getToken()).toBe(a);
    signedIn(b);
    expect(await getToken()).toBe(b);
  });

  test("server components still work when cookies are read-only", async () => {
    setCookie.mockImplementation(() => {
      throw new Error("read-only");
    });
    signedIn();
    expect(await getToken()).toBe(fresh);
  });

  test.each([
    ["query", () => fetchAuthQuery(query, {})],
    ["mutation", () => fetchAuthMutation(mutation, {})],
    ["action", () => fetchAuthAction(action, {})],
  ])("a rejected cookie token is replaced for a %s", async (_name, call) => {
    const token = jwt("cookie", 1800);
    signedIn(token);
    convexFetch.mockImplementation(async (_url, init) =>
      new Headers(init.headers).get("authorization") === `Bearer ${fresh}`
        ? success("ok")
        : rejected(),
    );
    expect(await call()).toBe("ok");
    expect(await getToken()).toBe(fresh);
    expect(sentTokens()).toEqual([`Bearer ${token}`, `Bearer ${fresh}`]);
    expect(upstreamGetToken).toHaveBeenCalledTimes(1);
    expect(setCookie).toHaveBeenCalledTimes(1);
  });

  test("a rejected fresh token is not retried", async () => {
    signedIn();
    convexFetch.mockImplementation(async () => rejected());
    await expect(fetchAuthMutation(mutation, {})).rejects.toThrow("InvalidAuthHeader");
    expect(convexFetch).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["function error", async () => Response.json({ status: "error", errorMessage: "boom" }, { status: 560 })],
    ["server error", async () => new Response("boom", { status: 500 })],
    ["network failure", async () => { throw new Error("boom"); }],
  ])("a mutation is sent once after a %s", async (_name, respond) => {
    signedIn(jwt("cookie", 1800));
    convexFetch.mockImplementation(respond);
    await expect(fetchAuthMutation(mutation, {})).rejects.toThrow("boom");
    expect(convexFetch).toHaveBeenCalledTimes(1);
  });

  test("a preloaded query recovers from a rejected cookie token", async () => {
    signedIn(jwt("cookie", 1800));
    convexFetch.mockImplementationOnce(async () => rejected());
    await preloadAuthQuery(query);
    expect(sentTokens()[1]).toBe(`Bearer ${fresh}`);
  });
});
