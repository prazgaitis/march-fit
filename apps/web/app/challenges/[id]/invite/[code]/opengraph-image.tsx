import { formatDateRange } from "@/lib/date-only";
import { getInvite } from "@/lib/invite";
import { shareImage, shareImageSize } from "@/lib/share-image";

export const alt = "Challenge invite";
export const size = shareImageSize;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const invite = await getInvite((await params).code);
  if (!invite) return shareImage({ title: "March Fitness", below: "Fitness challenges with friends" });
  return shareImage({
    above: `${invite.inviterName} invited you to`,
    title: invite.challengeName,
    below: formatDateRange(invite.startDate, invite.endDate),
  });
}
