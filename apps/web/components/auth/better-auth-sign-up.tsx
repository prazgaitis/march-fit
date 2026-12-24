"use client";

import { type FormEvent, useEffect, useState } from "react";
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
  if (!message) return "Unable to create your account. Please try again.";
  const lower = message.toLowerCase();
  if (lower.includes("already exist"))
    return "An account with this email already exists. Try signing in instead.";
  if (lower.includes("invalid") && lower.includes("password"))
    return "Incorrect email or password. Please try again.";
  return "Something went wrong. Please try again.";
}

export function BetterAuthSignUp() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safeReturnPath(searchParams.get("redirect_url"));
  const session = betterAuthClient.useSession();

  useEffect(() => {
    if (session.data?.user) router.replace(redirectTo);
  }, [session.data?.user, redirectTo, router]);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await betterAuthClient.signUp.email({
        name,
        email,
        password,
        callbackURL: redirectTo,
      });
      if (result.error) {
        setError(friendlyError(result.error.message));
        return;
      }
      setConfirming(true);
    } catch (cause) {
      console.error("Better Auth sign-up failed", cause);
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
      title="Create your account"
      footer={
        <>
          Already have an account?{" "}
          <AuthLink href={authHref("/sign-in", redirectTo)}>Sign in</AuthLink>
          <br />
          How we use your information: <AuthLink href="/privacy">Privacy</AuthLink>
        </>
      }
    >
      {/* Disabled until the session check finishes, so nothing submits too early. */}
      <fieldset disabled={session.isPending}>
        <GoogleSignIn redirectTo={redirectTo} />
        <form className="space-y-5" onSubmit={handleSubmit}>
          <AuthField label="Name">
            {(id) => (
              <input
                id={id}
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                className={authInputClass}
                placeholder="Your name"
              />
            )}
          </AuthField>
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
          <AuthField label="Password">
            {(id) => (
              <PasswordInput
                id={id}
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={authInputClass}
                placeholder="Min. 8 characters"
              />
            )}
          </AuthField>
          <AuthError>{error}</AuthError>
          <SubmitButton busy={isSubmitting}>
            {isSubmitting ? "Creating account..." : "Create account"}
          </SubmitButton>
        </form>
      </fieldset>
    </AuthShell>
  );
}
