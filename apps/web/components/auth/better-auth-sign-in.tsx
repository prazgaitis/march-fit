"use client";

import { type FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { PasswordInput } from "@/components/ui/password-input";
import { authHref, safeReturnPath } from "@/lib/auth-links";
import { betterAuthClient } from "@/lib/better-auth/client";
import {
  AuthError,
  AuthField,
  AuthLink,
  AuthShell,
  authInputClass,
  GoogleSignIn,
  SubmitButton,
} from "./auth-ui";
import { ConfirmEmail } from "./confirm-email";

function friendlyError(message: string | undefined): string {
  if (!message) return "Something went wrong. Please try again.";
  const lower = message.toLowerCase();
  if (lower.includes("invalid") || lower.includes("credential"))
    return "Incorrect email or password. Please try again.";
  if (lower.includes("not found") || lower.includes("no user"))
    return "No account found with this email. Try signing up instead.";
  return "Something went wrong. Please try again.";
}

export function BetterAuthSignIn() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safeReturnPath(searchParams.get("redirect_url"));
  const session = betterAuthClient.useSession();

  useEffect(() => {
    if (session.data?.user) router.replace(redirectTo);
  }, [session.data?.user, redirectTo, router]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Stored in a cookie the server render doesn't read.
  const [lastMethod, setLastMethod] = useState<string | null>(null);
  useEffect(
    () => setLastMethod(betterAuthClient.getLastUsedLoginMethod?.() ?? null),
    [],
  );

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await betterAuthClient.signIn.email({
        email,
        password,
        callbackURL: redirectTo,
      });
      if (result.error?.code === "EMAIL_NOT_VERIFIED") {
        setConfirming(true);
        return;
      }
      if (result.error) {
        setError(friendlyError(result.error.message));
        return;
      }
      router.push(redirectTo);
      router.refresh();
    } catch (cause) {
      console.error("Better Auth sign-in failed", cause);
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (confirming) {
    return (
      <ConfirmEmail
        email={email}
        redirectTo={redirectTo}
        onBack={() => setConfirming(false)}
      />
    );
  }

  return (
    <AuthShell
      title="Welcome back"
      footer={
        <>
          Don&apos;t have an account?{" "}
          <AuthLink href={authHref("/sign-up", redirectTo)}>Sign up</AuthLink>
        </>
      }
    >
      {/* Disabled until the session check finishes, so nothing submits too early. */}
      <fieldset disabled={session.isPending}>
        <GoogleSignIn
          redirectTo={redirectTo}
          lastUsed={lastMethod === "google"}
        />
        <form className="space-y-5" onSubmit={handleSubmit}>
          <AuthField
            label="Email"
            aside={
              lastMethod === "email" && (
                <span className="text-zinc-400">Last used</span>
              )
            }
          >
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
          <AuthField
            label="Password"
            aside={
              <Link
                href="/forgot-password"
                className="text-zinc-400 hover:text-white"
              >
                Forgot password?
              </Link>
            }
          >
            {(id) => (
              <PasswordInput
                id={id}
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={authInputClass}
                placeholder="Your password"
              />
            )}
          </AuthField>
          <AuthError>{error}</AuthError>
          <SubmitButton busy={isSubmitting}>
            {isSubmitting ? "Signing in..." : "Sign in"}
          </SubmitButton>
        </form>
      </fieldset>
    </AuthShell>
  );
}
