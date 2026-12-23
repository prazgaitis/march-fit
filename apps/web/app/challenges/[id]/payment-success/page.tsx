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
    <div className="relative min-h-dvh overflow-x-clip bg-[#141A27] text-[#F7F4F0]">
      <SiteHeader user={user} />
      <PaymentConfirmation challengeId={id} sessionId={sessionId ?? null} />
    </div>
  );
}
