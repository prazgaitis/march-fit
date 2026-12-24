"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

import { RibbonMark } from "@/components/brand/ribbon-mark";
import { IphoneAppLink, useIphoneAppUrl } from "@/components/site/iphone-app-link";
import { primaryPill, secondaryPill } from "@/components/site/pill";
import { useAction, useMutation } from "@/lib/convex-auth-react";
import { isUnauthenticatedConvexError } from "@/lib/convex-auth-error";
import { authHref } from "@/lib/auth-links";
import { formatPrice } from "@/lib/scoring-copy";

export type JoinState =
  | "signed-out"
  | "can-join"
  | "owes-payment"
  | "invite-only"
  | "ended";

interface JoinPanelProps {
  challengeId: string;
  state: JoinState;
  /** Null when the challenge is free. */
  price: { cents: number; currency: string; isMinimum: boolean } | null;
  /** Where sign-in and a cancelled checkout come back to. */
  returnPath: string;
  inviteCode?: string;
  /** The challenge to offer instead when this one is over. */
  next?: { id: string; name: string } | null;
}

export function JoinPanel({
  challengeId,
  state,
  price,
  returnPath,
  inviteCode,
  next,
}: JoinPanelProps) {
  const router = useRouter();
  const joinChallenge = useMutation(api.mutations.participations.join);
  const createCheckoutSession = useAction(api.actions.payments.createCheckoutSession);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [joined, setJoined] = useState(false);
  const iphoneAppUrl = useIphoneAppUrl();

  const id = challengeId as Id<"challenges">;
  const dashboardPath = `/challenges/${challengeId}/dashboard`;

  // Let the high five land before moving on. With an app to offer, wait for a choice.
  useEffect(() => {
    if (!joined || iphoneAppUrl) return;
    const timer = setTimeout(() => router.push(dashboardPath), 2000);
    return () => clearTimeout(timer);
  }, [joined, iphoneAppUrl, dashboardPath, router]);

  async function handleJoin() {
    setError(null);
    setIsWorking(true);
    try {
      if (price) {
        const { url } = await createCheckoutSession({
          challengeId: id,
          successUrl: `${window.location.origin}/challenges/${challengeId}/payment-success`,
          cancelUrl: `${window.location.origin}${returnPath}`,
          inviteCode,
        });
        if (!url) throw new Error("Checkout did not return a page to open");
        window.location.href = url;
        return;
      }
      router.prefetch(dashboardPath);
      await joinChallenge({ challengeId: id, inviteCode });
      setJoined(true);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      if (isUnauthenticatedConvexError(cause)) {
        router.push(authHref("/sign-in", returnPath));
        return;
      }
      if (/Already (joined|paid)/.test(message)) {
        router.push(dashboardPath);
        return;
      }
      console.error("Failed to join challenge", cause);
      setError(
        price
          ? "We couldn’t open the payment page. You haven’t been charged. Try again."
          : "We couldn’t add you to the challenge. Try again.",
      );
      setIsWorking(false);
    }
  }

  if (joined) {
    // Full screen, because on phones the button is in a bar far from this spot on the page.
    return createPortal(
      <div
        className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#141A27] px-5 text-center"
        role="status"
      >
        <RibbonMark mode="highfive" className="mt-20 h-32 w-36" />
        <p className="mt-6 font-display text-3xl text-[#F7F4F0]">You’re in!</p>
        {iphoneAppUrl && (
          <>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#9BA7BE]">
              Log workouts and sync Apple Health in the iPhone app. Sign in with this same account.
            </p>
            <div className="mt-8 flex w-full max-w-sm flex-col gap-2.5">
              <IphoneAppLink className={`${primaryPill} w-full`} />
              <Link href={dashboardPath} className={`${secondaryPill} w-full`}>
                Go to your dashboard
              </Link>
            </div>
          </>
        )}
      </div>,
      document.body,
    );
  }

  if (state === "invite-only") {
    return (
      <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3.5 text-sm leading-relaxed text-zinc-400">
        This challenge is invite-only. Ask someone who’s in it to send you their invite link.
      </div>
    );
  }

  if (state === "ended") {
    return next ? (
      <Link href={`/challenges/${next.id}`} className={`${primaryPill} w-full`}>
        See {next.name}
        <ArrowRight className="h-4 w-4" />
      </Link>
    ) : (
      <Link href="/challenges" className={`${secondaryPill} w-full`}>
        See other challenges
      </Link>
    );
  }

  const amount = price ? formatPrice(price.cents, price.currency) : null;
  const priceNote =
    price && (price.isMinimum ? `${amount} minimum. You choose the amount at checkout.` : null);

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#F7F4F0]/10 bg-[#141A27]/95 px-5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-md lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
      {error && (
        <p
          role="alert"
          className="mb-3 rounded-xl border border-red-500/20 bg-red-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-red-300"
        >
          {error}
        </p>
      )}

      {state === "signed-out" ? (
        <Link href={authHref("/sign-up", returnPath)} className={`${primaryPill} w-full`}>
          Sign up to join
          <ArrowRight className="h-4 w-4" />
        </Link>
      ) : (
        <button
          type="button"
          onClick={handleJoin}
          disabled={isWorking}
          className={`${primaryPill} w-full`}
        >
          {isWorking && <Loader2 className="h-4 w-4 animate-spin" />}
          {isWorking
            ? price
              ? "Opening payment…"
              : "Joining…"
            : state === "owes-payment"
              ? "Complete payment"
              : price
                ? price.isMinimum
                  ? `Join from ${amount}`
                  : `Join for ${amount}`
                : "Join challenge"}
          {!isWorking && <ArrowRight className="h-4 w-4" />}
        </button>
      )}

      {(priceNote || state === "signed-out") && (
        <p className="mt-2.5 text-center text-xs text-[#9BA7BE]">
          {state === "signed-out" ? (
            <>
              Already have an account?{" "}
              <Link
                href={authHref("/sign-in", returnPath)}
                className="font-medium text-[#ECD078] underline decoration-[#ECD078]/40 underline-offset-4 hover:decoration-[#ECD078]"
              >
                Sign in
              </Link>
            </>
          ) : (
            priceNote
          )}
        </p>
      )}
    </div>
  );
}
