import betterAuthTest from "@convex-dev/better-auth/test";
import { components } from "@repo/backend/_generated/api";
import { beforeEach, expect, it, vi } from "vitest";
import { createTestContext } from "../helpers/convex";

type Row = Record<string, unknown>;
let t: ReturnType<typeof createTestContext>;

const SITE = "http://localhost:3000";
const person = { name: "New", email: "new@example.com", password: "password-one" };
let emails: { to: string[]; html: string }[];
let request: (path: string, body?: Row, cookie?: string) => Promise<Response>;

const cookies = (response: Response) =>
  response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const linkIn = (html: string) => /href="([^"]+)"/.exec(html)![1].replace(/&amp;/g, "&").replace(SITE + "/api/auth", "");

beforeEach(async () => {
  t = createTestContext();
  betterAuthTest.register(t as never);
  emails = [];
  vi.stubEnv("SITE_URL", SITE);
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.stubEnv("BETTER_AUTH_SECRET", "a-secret-that-is-only-used-in-tests");
  vi.stubEnv("GOOGLE_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url).includes("resend.com")) {
      emails.push(JSON.parse(String(init?.body)));
      return Response.json({});
    }
    const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const claims = { sub: "g1", email: person.email, email_verified: true, name: "Owner" };
    return Response.json({
      access_token: "a", token_type: "Bearer",
      id_token: `${part({ alg: "none" })}.${part(claims)}.x`,
    });
  });
  request = (path, body, cookie = "") =>
    t.fetch(`/api/auth${path}`, {
      method: body ? "POST" : "GET",
      headers: { origin: SITE, "content-type": "application/json", cookie },
      body: body && JSON.stringify(body),
    });
});

const rows = (model: "user" | "session" | "account") =>
  t.run(async (ctx) => {
    const found = await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model, paginationOpts: { cursor: null, numItems: 10 },
    });
    return found.page as Row[];
  });

const signIn = (password = person.password) =>
  request("/sign-in/email", { email: person.email, password });

it("signs a new account in only after the emailed link is opened", async () => {
  expect((await request("/sign-up/email", { ...person, callbackURL: "/challenges" })).status).toBe(200);
  expect(await rows("session")).toHaveLength(0);
  expect(emails).toMatchObject([{ to: [person.email] }]);

  const refused = await signIn();
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
  expect(cookies(refused)).not.toContain("session_token");

  const opened = await request(linkIn(emails[0].html));
  expect(opened.headers.get("location")).toBe("/challenges");
  expect(cookies(opened)).toContain("session_token");
  expect((await signIn()).status).toBe(200);
});

it("sends the link again on request", async () => {
  await request("/sign-up/email", person);
  const again = await request("/send-verification-email", { email: person.email, callbackURL: "/challenges" });
  expect(again.status).toBe(200);
  expect(emails).toHaveLength(2);
});

it("keeps earlier accounts working", async () => {
  await request("/sign-up/email", person);
  await t.run((ctx) =>
    ctx.runMutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: "user",
        where: [{ field: "email", value: person.email }],
        update: { createdAt: Date.UTC(2026, 2, 1) },
      },
    }),
  );
  expect((await signIn()).status).toBe(200);
});

it("accepts a password reset as confirmation", async () => {
  await request("/sign-up/email", person);
  await request("/request-password-reset", { email: person.email, redirectTo: "/reset-password" });
  const opened = await request(linkIn(emails[1].html));
  const token = new URL(opened.headers.get("location")!, SITE).searchParams.get("token");
  expect((await request("/reset-password", { token, newPassword: "password-two" })).status).toBe(200);
  expect((await signIn("password-two")).status).toBe(200);
});

it("drops an unconfirmed password when the owner signs in another way", async () => {
  await request("/sign-up/email", person);
  const start = await request("/sign-in/social", { provider: "google", callbackURL: "/challenges" });
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  const done = await request(`/callback/google?code=c&state=${state}`, undefined, cookies(start));
  expect(done.headers.get("location")).toBe("/challenges");
  expect(cookies(done)).toContain("session_token");
  expect(await rows("user")).toMatchObject([{ email: person.email, emailVerified: true }]);
  expect((await rows("account")).map((a) => a.providerId)).toEqual(["google"]);
  expect((await signIn()).status).toBe(401);
});
