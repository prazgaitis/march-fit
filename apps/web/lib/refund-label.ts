import { formatPrice } from "@/lib/scoring-copy";

/** "Refunded $30" or "Partly refunded $10", or null when nothing was given back. */
export function refundLabel(payment: {
  amountInCents: number;
  refundedAmountInCents?: number;
  currency: string;
}): string | null {
  const refunded = payment.refundedAmountInCents;
  if (!refunded) return null;
  const label = refunded < payment.amountInCents ? "Partly refunded" : "Refunded";
  return `${label} ${formatPrice(refunded, payment.currency)}`;
}
