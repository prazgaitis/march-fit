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

let appleKey: Row;
const encode = (value: string | ArrayBuffer) => Buffer.from(value as string).toString("base64url");

/** Signs in with an identity token like the one an iPhone gets from Apple. */
async function appleSignIn(claims: Row, nonce = "n1") {
  const rsa = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const pair = (await crypto.subtle.generateKey(
    { ...rsa, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"],
  )) as CryptoKeyPair;
  appleKey = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1", alg: "RS256" };
  const now = Math.floor(Date.now() / 1000);
  const unsigned = [
    { alg: "RS256", kid: "k1" },
    { iss: "https://appleid.apple.com", aud: "fit.march.ios", iat: now, exp: now + 600, nonce: "n1", email_verified: true, ...claims },
  ].map((part) => encode(JSON.stringify(part))).join(".");
  const signature = await crypto.subtle.sign(rsa.name, pair.privateKey, new TextEncoder().encode(unsigned));
  return request("/sign-in/social", {
    provider: "apple", idToken: { token: `${unsigned}.${encode(signature)}`, nonce },
  });
}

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
    if (String(url).includes("appleid.apple.com/auth/keys")) return Response.json({ keys: [appleKey] });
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

const hidden = "x7k2p9qwer@privaterelay.appleid.com";

it("creates an account with Apple once, then signs in to it", async () => {
  const first = await appleSignIn({ sub: "a1", email: hidden });
  expect(first.status).toBe(200);
  expect(cookies(first)).toContain("session_token");
  expect((await appleSignIn({ sub: "a1", email: hidden })).status).toBe(200);
  expect(await rows("user")).toMatchObject([{ email: hidden, emailVerified: true }]);
  expect(await rows("account")).toHaveLength(1);
});

it("refuses an Apple token for another app or another request", async () => {
  expect((await appleSignIn({ sub: "a1", email: hidden, aud: "other.app" })).status).toBe(401);
  expect((await appleSignIn({ sub: "a1", email: hidden }, "n2")).status).toBe(401);
  expect(await rows("user")).toHaveLength(0);
});

it("links Apple to the member with the same address", async () => {
  await request("/sign-up/email", person);
  await request(linkIn(emails[0].html));
  expect((await appleSignIn({ sub: "a1", email: person.email })).status).toBe(200);
  expect(await rows("user")).toHaveLength(1);
  expect((await signIn()).status).toBe(200);
});

it("lets someone who joined with Apple set a password for the website", async () => {
  await appleSignIn({ sub: "a1", email: hidden });
  await request("/request-password-reset", { email: hidden, redirectTo: "/reset-password" });
  expect(emails).toMatchObject([{ to: [hidden] }]);
  const opened = await request(linkIn(emails[0].html));
  const token = new URL(opened.headers.get("location")!, SITE).searchParams.get("token");
  expect((await request("/reset-password", { token, newPassword: "password-two" })).status).toBe(200);
  expect((await request("/sign-in/email", { email: hidden, password: "password-two" })).status).toBe(200);
});
