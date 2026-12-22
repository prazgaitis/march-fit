"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2 } from "lucide-react";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { RibbonMark } from "@/components/brand/ribbon-mark";
import { IphoneAppLink } from "@/components/site/iphone-app-link";
import { primaryPill, secondaryPill } from "@/components/site/pill";
import { useAction } from "@/lib/convex-auth-react";

export function PaymentConfirmation({
  challengeId,
  sessionId,
}: {
  challengeId: string;
  sessionId: string | null;
}) {
  const [status, setStatus] = useState<"checking" | "confirmed" | "unconfirmed">(
    sessionId ? "checking" : "unconfirmed",
  );
  const verifyCheckoutSession = useAction(api.actions.payments.verifyCheckoutSession);

  const verify = useCallback(async () => {
    if (!sessionId) return;
    setStatus("checking");
    try {
      const { success } = await verifyCheckoutSession({
        challengeId: challengeId as Id<"challenges">,
        sessionId,
      });
      setStatus(success ? "confirmed" : "unconfirmed");
    } catch (error) {
      console.error("Payment verification error:", error);
      setStatus("unconfirmed");
    }
  }, [challengeId, sessionId, verifyCheckoutSession]);

  useEffect(() => {
    void verify();
  }, [verify]);

  if (status === "checking") {
    return (
      <main
        className="mx-auto flex max-w-md flex-col items-center justify-center px-5 py-24 text-center"
        role="status"
      >
        <RibbonMark mode="stride" className="h-14 w-14" />
        <p className="mt-4 text-sm text-[#9BA7BE]">Confirming your payment…</p>
      </main>
    );
  }

  if (status === "confirmed") return <PaymentConfirmed challengeId={challengeId} />;

  return (
    <main className="mx-auto flex max-w-md flex-col items-center px-5 py-16 sm:py-24">
      <div className="w-full rounded-2xl border border-[#F7F4F0]/10 bg-[#192030] p-6 sm:p-7">
        <h1 className="font-display text-2xl text-[#F7F4F0]">
          We can’t confirm your payment yet
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-[#9BA7BE]">
          {sessionId
            ? "If you finished paying, it can take a minute to come through. Check again before you pay a second time."
            : "This page didn’t come from a finished checkout. Go back to the challenge to see whether you’re in."}
        </p>
        <div className="mt-6 flex flex-col gap-2.5">
          {sessionId && (
            <button type="button" onClick={verify} className={`${primaryPill} w-full`}>
              <Loader2 className="hidden h-4 w-4 animate-spin" />
              Check again
            </button>
          )}
          <Link
            href={`/challenges/${challengeId}`}
            className={`${sessionId ? secondaryPill : primaryPill} w-full`}
          >
            Back to the challenge
          </Link>
        </div>
      </div>
    </main>
  );
}

export function PaymentConfirmed({ challengeId }: { challengeId: string }) {
  return (
    <main className="mx-auto flex max-w-lg flex-col items-center px-5 py-12 text-center sm:py-20">
      <div className="flex h-36 w-36 items-center justify-center rounded-[28px] border border-[#F7F4F0]/10 bg-[#192030] p-6 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.65)]">
        <RibbonMark mode="highfive" className="h-full w-full" label="You are in" />
      </div>

      <div className="mt-7 inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        <span>Registration confirmed</span>
      </div>

      <h1 className="mt-4 font-display text-3xl text-[#F7F4F0] sm:text-4xl">You’re in!</h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-[#9BA7BE] sm:text-base">
        Payment received and your spot is confirmed. Set up your profile, connect Strava, and invite
        friends from your dashboard.
      </p>

      <div className="mt-8 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
        <Link
          href={`/challenges/${challengeId}/dashboard`}
          className={`${primaryPill} w-full sm:w-auto`}
        >
          Go to your dashboard
          <ArrowRight className="h-4 w-4" />
        </Link>
        <IphoneAppLink className={`${secondaryPill} w-full sm:w-auto`} />
      </div>
    </main>
  );
}
