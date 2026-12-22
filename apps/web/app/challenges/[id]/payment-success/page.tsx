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
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[440px] bg-[radial-gradient(ellipse_55%_45%_at_42%_-10%,rgba(216,137,162,0.14),transparent_70%),radial-gradient(ellipse_50%_45%_at_60%_-5%,rgba(236,208,120,0.12),transparent_70%)]"
      />
      <SiteHeader user={user} />
      <PaymentConfirmation challengeId={id} sessionId={sessionId ?? null} />
    </div>
  );
}
