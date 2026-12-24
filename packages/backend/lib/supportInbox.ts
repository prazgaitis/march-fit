/**
 * Passes mail sent to the support address on to a private inbox. The provider
 * announces each message with a signed webhook, and its contents are fetched
 * separately.
 */

export const SUPPORT_ADDRESS = "support@march.fit";

const API = "https://api.resend.com/emails";
const MAX_AGE_SECONDS = 5 * 60;

function base64ToBytes(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

/** Checks a webhook's signature: HMAC-SHA256 over "id.timestamp.body". */
export async function isSignedWebhook(
  headers: Headers,
  body: string,
  secret: string,
  now = Date.now(),
): Promise<boolean> {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures) return false;
  if (!(Math.abs(now / 1000 - Number(timestamp)) <= MAX_AGE_SECONDS)) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    base64ToBytes(secret.replace(/^whsec_/, "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
  for (const entry of signatures.split(" ")) {
    const [version, value] = entry.split(",");
    if (version !== "v1" || !value) continue;
    try {
      if (await crypto.subtle.verify("HMAC", key, base64ToBytes(value), signed)) return true;
    } catch {
      // Not valid base64, so not a match.
    }
  }
  return false;
}

type Received = {
  type?: string;
  data?: { email_id?: string; from?: string; to?: string[]; received_for?: string[] };
};

/** The message to pass on, or null when it wasn't written to support. */
export function supportEmailId(payload: Received): string | null {
  if (payload.type !== "email.received" || !payload.data?.email_id) return null;
  const { email_id, from = "", to = [], received_for = [] } = payload.data;
  const isSupport = (address: string) => address.toLowerCase().includes(SUPPORT_ADDRESS);
  // Our own mail coming back would go round in circles.
  if (isSupport(from) || !(to.some(isSupport) || [received_for].flat().some(isSupport))) return null;
  return email_id;
}

type Email = {
  from: string;
  subject?: string;
  text?: string | null;
  html?: string | null;
  reply_to?: string[] | null;
  attachments?: unknown[];
};
type Attachments = { data?: { filename?: string; download_url: string }[] };

export async function forwardSupportEmail(emailId: string, forwardTo: string, apiKey: string) {
  const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  const path = `${API}/receiving/${encodeURIComponent(emailId)}`;
  const read = async <T>(url: string): Promise<T> => {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Reading a support email failed: ${response.status}`);
    return (await response.json()) as T;
  };
  const email = await read<Email>(path);
  const files = email.attachments?.length ? (await read<Attachments>(`${path}/attachments`)).data : [];

  const response = await fetch(API, {
    method: "POST",
    // A repeated webhook must not send the same message twice.
    headers: { ...headers, "Idempotency-Key": `support-${emailId}` },
    body: JSON.stringify({
      from: `March Fit support <${SUPPORT_ADDRESS}>`,
      to: [forwardTo],
      reply_to: email.reply_to?.length ? email.reply_to : [email.from],
      subject: email.subject || "(no subject)",
      text: `From: ${email.from}\n\n${email.text ?? "This message has no plain text."}`,
      ...(email.html ? { html: `<p>From: ${escapeHtml(email.from)}</p>${email.html}` } : {}),
      attachments: (files ?? []).map((file) => ({
        filename: file.filename ?? "attachment",
        path: file.download_url,
      })),
    }),
  });
  if (!response.ok) throw new Error(`Forwarding a support email failed: ${response.status}`);
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
