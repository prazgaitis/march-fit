"use client";

import { useState } from "react";

import { betterAuthClient } from "@/lib/better-auth/client";
import { AuthError, AuthShell, authSecondaryClass } from "./auth-ui";

/** Shown after sign-up, and when signing in before opening the link. */
export function ConfirmEmail({
  email,
  redirectTo,
  onBack,
}: {
  email: string;
  redirectTo: string;
  onBack: () => void;
}) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  async function resend() {
    setStatus("sending");
    try {
      const { error } = await betterAuthClient.sendVerificationEmail({
        email,
        callbackURL: redirectTo,
      });
      setStatus(error ? "failed" : "sent");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <AuthShell
      title="Check your email"
      intro={
        <>
          Open the link we sent to <span className="text-[#F7F4F0]">{email}</span> to
          confirm your account.
        </>
      }
      footer={
        <button
          type="button"
          onClick={onBack}
          className="font-medium text-[#ECD078] underline decoration-[#ECD078]/40 underline-offset-4 transition-colors hover:decoration-[#ECD078]"
        >
          Use a different email
        </button>
      }
    >
      <div className="space-y-4">
        <button
          type="button"
          onClick={resend}
          disabled={status === "sending" || status === "sent"}
          className={authSecondaryClass}
        >
          {status === "sent" ? "Email sent" : status === "sending" ? "Sending..." : "Resend email"}
        </button>
        <AuthError>
          {status === "failed" && "The email couldn\u2019t be sent. Please try again."}
        </AuthError>
      </div>
    </AuthShell>
  );
}
