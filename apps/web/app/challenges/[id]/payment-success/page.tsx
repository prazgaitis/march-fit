import { PaymentConfirmation } from "./payment-confirmation";
import { SiteHeader } from "@/components/site/site-header";
import { getCurrentUser } from "@/lib/auth";

interface PaymentSuccessPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ session_id?: string }>;
}

export default async function PaymentSuccessPage({
  params,
  searchParams,
}: PaymentSuccessPageProps) {
  const [{ id }, { session_id: sessionId }, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);

  return (
    <div className="min-h-dvh bg-black text-white">
      <SiteHeader user={user} />
      <PaymentConfirmation challengeId={id} sessionId={sessionId ?? null} />
    </div>
  );
}
