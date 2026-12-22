"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { FlipBoard } from "@/components/brand/flip-board";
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
      <main className="mx-auto flex max-w-6xl items-center gap-4 px-5 py-20 text-lg" role="status">
        <Loader2 className="h-6 w-6 animate-spin" />
        Confirming your payment…
      </main>
    );
  }

  if (status === "confirmed") return <PaymentConfirmed challengeId={challengeId} />;

  return (
    <main className="mx-auto max-w-6xl px-5 py-20">
      <h1 className="text-balance text-4xl font-black uppercase tracking-tight sm:text-5xl">
        We can’t confirm your payment yet
      </h1>
      <p className="mb-8 mt-4 max-w-lg text-lg text-zinc-300">
        {sessionId
          ? "If you finished paying, it can take a minute to come through. Check again before you pay a second time."
          : "This page didn’t come from a finished checkout. Go back to the challenge to see whether you’re in."}
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        {sessionId && (
          <button type="button" onClick={verify} className={primaryPill}>
            Check again
          </button>
        )}
        <Link
          href={`/challenges/${challengeId}`}
          className={sessionId ? secondaryPill : primaryPill}
        >
          Back to the challenge
        </Link>
      </div>
    </main>
  );
}

export function PaymentConfirmed({ challengeId }: { challengeId: string }) {
  return (
    <main className="mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-6 sm:pt-12 lg:grid-cols-[1.4fr_1fr] lg:items-center lg:gap-16 lg:py-24">
      <FlipBoard rows={["YOU ARE", "  IN!  "]} label="You are in" />
      <div>
        <h1 className="text-balance text-4xl font-black uppercase leading-[0.95] tracking-tight sm:text-5xl">
          Payment received
        </h1>
        <p className="mb-8 mt-5 text-lg text-zinc-300">
          Your spot is confirmed. Set up your profile, connect Strava and invite the people you want
          to beat, all from your dashboard.
        </p>
        <div className="flex flex-col gap-3">
          <Link href={`/challenges/${challengeId}/dashboard`} className={primaryPill}>
            Go to your dashboard
          </Link>
          <IphoneAppLink className={secondaryPill} />
        </div>
      </div>
    </main>
  );
}
