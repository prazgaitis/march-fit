import { afterEach, expect, it, vi } from "vitest";
import {
  forwardSupportEmail,
  isSignedWebhook,
  supportEmailId,
} from "../../../../packages/backend/lib/supportInbox";

const secret = `whsec_${btoa("a-test-signing-secret")}`;
const now = Date.UTC(2027, 0, 2);

async function signed(body: string, at = now) {
  const timestamp = String(Math.floor(at / 1000));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("a-test-signing-secret"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`m1.${timestamp}.${body}`));
  return new Headers({
    "svix-id": "m1",
    "svix-timestamp": timestamp,
    "svix-signature": `v1,AAAA v1,${btoa(String.fromCharCode(...new Uint8Array(mac)))}`,
  });
}

afterEach(() => vi.unstubAllGlobals());

it("accepts only recent, correctly signed webhooks", async () => {
  expect(await isSignedWebhook(await signed("{}"), "{}", secret, now)).toBe(true);
  expect(await isSignedWebhook(await signed("{}"), '{"a":1}', secret, now)).toBe(false);
  expect(await isSignedWebhook(await signed("{}", now - 600_000), "{}", secret, now)).toBe(false);
  expect(await isSignedWebhook(await signed("{}"), "{}", `whsec_${btoa("other")}`, now)).toBe(false);
  expect(await isSignedWebhook(new Headers(), "{}", secret, now)).toBe(false);
});

it("picks out mail written to support", () => {
  const mail = (data: object) => supportEmailId({ type: "email.received", data: { email_id: "e1", ...data } });
  expect(mail({ from: "a@example.com", to: ["March Fit <Support@march.fit>"] })).toBe("e1");
  expect(mail({ from: "a@example.com", to: ["other@march.fit"] })).toBeNull();
  expect(mail({ from: "support@march.fit", to: ["support@march.fit"] })).toBeNull();
  expect(supportEmailId({ type: "email.sent", data: { email_id: "e1", to: ["support@march.fit"] } })).toBeNull();
});

it("forwards the message so a reply goes to the sender", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith("/attachments"))
      return Response.json({ data: [{ filename: "shot.png", download_url: "https://files.example/1" }] });
    if (url.includes("/receiving/"))
      return Response.json({ from: "A <a@example.com>", subject: "Help", text: "Hi", html: "<p>Hi</p>", attachments: [{}] });
    return Response.json({ id: "sent" });
  });
  await forwardSupportEmail("e1", "inbox@example.com", "key");
  const sent = JSON.parse(String(calls.at(-1)!.init!.body));
  expect(sent).toMatchObject({
    to: ["inbox@example.com"],
    reply_to: ["A <a@example.com>"],
    subject: "Help",
    text: "From: A <a@example.com>\n\nHi",
    html: "<p>From: A &lt;a@example.com&gt;</p><p>Hi</p>",
    attachments: [{ filename: "shot.png", path: "https://files.example/1" }],
  });
  vi.stubGlobal("fetch", async () => new Response(null, { status: 500 }));
  await expect(forwardSupportEmail("e1", "inbox@example.com", "key")).rejects.toThrow();
});
