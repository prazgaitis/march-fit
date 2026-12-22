"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { api } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";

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

  const id = challengeId as Id<"challenges">;
  const dashboardPath = `/challenges/${challengeId}/dashboard`;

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
      await joinChallenge({ challengeId: id, inviteCode });
      router.push(dashboardPath);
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

  if (state === "invite-only") {
    return (
      <p className="text-lg text-zinc-300">
        This challenge is invite-only. Ask someone who’s in it to send you their invite link.
      </p>
    );
  }

  if (state === "ended") {
    return next ? (
      <Link href={`/challenges/${next.id}`} className={primaryPill}>
        See {next.name}
      </Link>
    ) : (
      <Link href="/challenges" className={secondaryPill}>
        See other challenges
      </Link>
    );
  }

  const amount = price ? formatPrice(price.cents, price.currency) : null;
  const priceNote =
    price && (price.isMinimum ? `${amount} minimum. You choose the amount at checkout.` : null);

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800 bg-black px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 lg:static lg:border-0 lg:p-0">
      {error && (
        <p role="alert" className="mb-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {state === "signed-out" ? (
        <Link href={authHref("/sign-up", returnPath)} className={`${primaryPill} w-full lg:w-auto`}>
          Sign up to join
        </Link>
      ) : (
        <button
          type="button"
          onClick={handleJoin}
          disabled={isWorking}
          className={`${primaryPill} w-full lg:w-auto`}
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
        </button>
      )}

      {(priceNote || state === "signed-out") && (
        <p className="mt-2 text-center text-sm text-zinc-400 lg:mt-4 lg:text-left">
          {state === "signed-out" ? (
            <>
              Already have an account?{" "}
              <Link
                href={authHref("/sign-in", returnPath)}
                className="font-semibold text-white underline underline-offset-4"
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
