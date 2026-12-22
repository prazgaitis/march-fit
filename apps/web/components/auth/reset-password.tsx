"use client";

import { FormEvent, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

import { betterAuthClient } from "@/lib/better-auth/client";
import { PasswordInput } from "@/components/ui/password-input";
import {
  AuthError,
  AuthField,
  AuthLink,
  AuthShell,
  authInputClass,
  authPrimaryClass,
  SubmitButton,
} from "./auth-ui";

export function ResetPassword() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const tokenError = searchParams.get("error");

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);

  if (tokenError || !token) {
    return (
      <AuthShell
        title="This link has expired"
        intro="Password reset links only work for a short time. Request a new one to continue."
        footer={<AuthLink href="/sign-in">Back to sign in</AuthLink>}
      >
        <Link href="/forgot-password" className={authPrimaryClass}>
          Request a new link
        </Link>
      </AuthShell>
    );
  }

  if (success) {
    return (
      <AuthShell
        title="Password updated"
        intro="You can now sign in with your new password."
      >
        <Link href="/sign-in" className={authPrimaryClass}>
          Sign in
        </Link>
      </AuthShell>
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await betterAuthClient.resetPassword({
        newPassword: password,
        token: token!,
      });

      if (result.error) {
        console.error(
          "[reset-password] resetPassword error:",
          JSON.stringify(result.error, null, 2),
        );
        setError(
          `Failed to reset password: ${result.error.message || result.error.statusText || "Unknown error"}`,
        );
        return;
      }

      setSuccess(true);
    } catch (err) {
      console.error("[reset-password] resetPassword exception:", err);
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Set a new password"
      footer={<AuthLink href="/sign-in">Back to sign in</AuthLink>}
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        <AuthField label="New password">
          {(id) => (
            <PasswordInput
              id={id}
              autoComplete="new-password"
              required
              minLength={8}
              defaultVisible
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={authInputClass}
              placeholder="Min. 8 characters"
            />
          )}
        </AuthField>
        <AuthField label="Confirm password">
          {(id) => (
            <PasswordInput
              id={id}
              autoComplete="new-password"
              required
              minLength={8}
              defaultVisible
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className={authInputClass}
              placeholder="Re-enter password"
            />
          )}
        </AuthField>
        <AuthError>{error}</AuthError>
        <SubmitButton busy={isSubmitting}>
          {isSubmitting ? "Resetting..." : "Reset password"}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
