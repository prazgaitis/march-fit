"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

import { betterAuthClient } from "@/lib/better-auth/client";
import {
  AuthError,
  AuthField,
  AuthLink,
  AuthShell,
  authInputClass,
  authSecondaryClass,
  SubmitButton,
} from "./auth-ui";

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await betterAuthClient.requestPasswordReset({
        email,
        redirectTo: "/reset-password",
      });

      if (result.error) {
        setError("Something went wrong. Please try again.");
        return;
      }

      setSubmitted(true);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <AuthShell
        title="Check your email"
        intro={
          <>
            If an account exists for <span className="text-white">{email}</span>
            , we&apos;ve sent a password reset link.
          </>
        }
      >
        <Link href="/sign-in" className={authSecondaryClass}>
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Forgot your password?"
      intro="Enter your email and we'll send you a reset link."
      footer={<AuthLink href="/sign-in">Back to sign in</AuthLink>}
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        <AuthField label="Email">
          {(id) => (
            <input
              id={id}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={authInputClass}
              placeholder="you@example.com"
            />
          )}
        </AuthField>
        <AuthError>{error}</AuthError>
        <SubmitButton busy={isSubmitting}>
          {isSubmitting ? "Sending..." : "Send reset link"}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
