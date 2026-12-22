import { beforeEach, describe, expect, test, vi } from "vitest";

const upstreamGetToken = vi.fn();
let requestHeaders = new Headers();

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));
vi.mock("@convex-dev/better-auth/nextjs", () => ({
  convexBetterAuthNextJs: () => ({ getToken: upstreamGetToken }),
}));
vi.mock("@/lib/server-convex-env", () => ({
  getServerConvexUrl: () => "https://test.convex.cloud",
  getServerConvexSiteUrl: () => "https://test.convex.site",
}));

import { getToken, isAuthenticated } from "@/lib/server-auth";

describe("server token lookup", () => {
  beforeEach(() => upstreamGetToken.mockReset().mockResolvedValue("jwt"));

  test("anonymous requests never reach Convex", async () => {
    requestHeaders = new Headers({ cookie: "theme=dark" });
    expect(await getToken()).toBeUndefined();
    expect(await isAuthenticated()).toBe(false);
    expect(upstreamGetToken).not.toHaveBeenCalled();
  });

  test.each([
    ["session cookie", { cookie: "better-auth.session_token=abc" }],
    ["secure session cookie", { cookie: "__Secure-better-auth.session_token=abc" }],
    ["bearer token", { authorization: "Bearer abc" }],
  ])("requests with a %s ask Convex", async (_name, init) => {
    requestHeaders = new Headers(init as Record<string, string>);
    expect(await getToken()).toBe("jwt");
    expect(await isAuthenticated()).toBe(true);
  });
});
