"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { BrandMark } from "@/components/brand/brand-mark";
import { betterAuthClient } from "@/lib/better-auth/client";
import { cn } from "@/lib/utils";

/** Text stays at 16px on mobile so iPhones don't zoom in on focus. */
export const authInputClass =
  "h-11 w-full rounded-xl border border-[#F7F4F0]/12 bg-[#141A27] px-3.5 text-base text-[#F7F4F0] shadow-none placeholder:text-[#9BA7BE]/60 transition-colors focus:border-[#ECD078]/60 focus:bg-[#141A27] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ECD078]/25 disabled:opacity-60 sm:text-sm";

const buttonClass =
  "flex h-11 w-full items-center justify-center gap-2.5 rounded-xl text-sm font-semibold transition-all active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ECD078] disabled:pointer-events-none disabled:opacity-50";

export const authPrimaryClass = cn(
  buttonClass,
  "bg-[#ECD078] text-[#192030] shadow-[0_2px_10px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.45)] hover:bg-[#F2DB90]",
);
export const authSecondaryClass = cn(
  buttonClass,
  "border border-[#F7F4F0]/14 bg-[#F7F4F0]/[0.05] text-[#F7F4F0] hover:border-[#F7F4F0]/25 hover:bg-[#F7F4F0]/[0.09]",
);

export function AuthShell({
  title,
  intro,
  footer,
  children,
}: {
  title: string;
  intro?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-x-clip bg-[#141A27] px-5 pb-16 pt-[calc(2rem+env(safe-area-inset-top))] text-[#F7F4F0]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[440px] bg-[radial-gradient(ellipse_55%_45%_at_42%_-10%,rgba(216,137,162,0.14),transparent_70%),radial-gradient(ellipse_50%_45%_at_60%_-5%,rgba(236,208,120,0.09),transparent_70%)]"
      />

      <div className="relative flex w-full max-w-[400px] flex-col items-center">
        <BrandMark className="mb-6" />

        <div className="w-full rounded-2xl border border-[#F7F4F0]/10 bg-[#192030] p-6 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(247,244,240,0.07)] sm:p-7">
          <h1 className="font-display text-balance text-2xl tracking-[-0.015em] text-[#F7F4F0]">
            {title}
          </h1>
          {intro && <p className="mt-1.5 text-sm leading-relaxed text-[#9BA7BE]">{intro}</p>}
          <div className="mt-6">{children}</div>
        </div>

        {footer && <p className="mt-6 text-center text-sm text-[#9BA7BE]">{footer}</p>}
      </div>
    </main>
  );
}

export function AuthLink(props: ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      className="font-medium text-[#ECD078] underline decoration-[#ECD078]/40 underline-offset-4 transition-colors hover:decoration-[#ECD078]"
    />
  );
}

export function AuthField({
  label,
  aside,
  children,
}: {
  label: string;
  aside?: ReactNode;
  children: (id: string) => ReactNode;
}) {
  const id = `auth-${label.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <label htmlFor={id} className="font-medium text-[#F7F4F0]/85">
          {label}
        </label>
        {aside}
      </div>
      {children(id)}
    </div>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p
      role="alert"
      className="rounded-xl border border-red-400/25 bg-red-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-red-300"
    >
      {children}
    </p>
  );
}

export function SubmitButton({
  busy,
  children,
}: {
  busy: boolean;
  children: ReactNode;
}) {
  return (
    <button type="submit" disabled={busy} className={authPrimaryClass}>
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function GoogleSignIn({
  redirectTo,
  lastUsed = false,
}: {
  redirectTo: string;
  lastUsed?: boolean;
}) {
  const [isLoading, setIsLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleClick() {
    setIsLoading(true);
    setFailed(false);
    try {
      const { error } = await betterAuthClient.signIn.social({
        provider: "google",
        callbackURL: redirectTo,
      });
      if (!error) return;
    } catch (error) {
      console.error("Google sign-in failed", error);
    }
    setFailed(true);
    setIsLoading(false);
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={handleClick}
        disabled={isLoading}
        className={authSecondaryClass}
      >
        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
        <span>{isLoading ? "Redirecting..." : "Continue with Google"}</span>
        {lastUsed && (
          <span className="rounded-md bg-[#F7F4F0]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#F7F4F0]/80">
            Last used
          </span>
        )}
      </button>
      <AuthError>{failed && "Google sign-in failed. Please try again."}</AuthError>
      <div className="flex items-center gap-3 py-2 text-xs text-[#9BA7BE]/75">
        <span className="h-px flex-1 bg-[#F7F4F0]/10" />
        <span>or continue with email</span>
        <span className="h-px flex-1 bg-[#F7F4F0]/10" />
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}
