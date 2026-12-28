import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { notDeleted } from "./activityFilters";
import { challengeAdminIds } from "./challengeAdmin";
import { coerceDateOnlyToString, formatDateOnlyFromUtcMs } from "./dateOnly";
import { DEFAULT_FROM_EMAIL, emailButton, escapeHtml, wrapEmailTemplate } from "./emailTemplate";
import { findUnusual } from "./flagReview";
import { resend } from "./resend";
import { SUS_REVIEW_SCORE } from "./susScore";

const DAY_MS = 24 * 60 * 60 * 1000;
// Late entries and flags keep coming for a little while after the last day.
const DAYS_AFTER_END = 3;
const SHOWN = 5;

export function needsSummary(challenge: Doc<"challenges">, now: number) {
  return (
    !challenge.finishedAt &&
    coerceDateOnlyToString(challenge.startDate) <= formatDateOnlyFromUtcMs(now) &&
    coerceDateOnlyToString(challenge.endDate) >= formatDateOnlyFromUtcMs(now - DAYS_AFTER_END * DAY_MS)
  );
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function section(title: string, items: { text: string; detail?: string; href: string }[], allHref: string) {
  if (items.length === 0) return "";
  const rows = items
    .slice(0, SHOWN)
    .map(
      ({ text, detail, href }) =>
        `<p style="margin: 0 0 12px;"><a href="${href}" style="color: #F7F4F0;">${escapeHtml(text)}</a>${
          detail ? `<br /><span style="color: #9BA7BE; font-size: 13px;">${escapeHtml(detail)}</span>` : ""
        }</p>`,
    )
    .join("");
  const more =
    items.length > SHOWN
      ? `<p style="margin: 0 0 12px;"><a href="${allHref}" style="color: #E39AAD;">${items.length - SHOWN} more</a></p>`
      : "";
  return `<h2 style="margin: 24px 0 12px; font-size: 16px; color: #F7F4F0;">${title}</h2>${rows}${more}`;
}

/** Emails each admin what is waiting for them. Sends nothing when there is nothing to review. */
export async function sendAdminSummary(ctx: MutationCtx, challenge: Doc<"challenges">, now: number) {
  const admin = `${process.env.SITE_URL || "https://www.march.fit"}/challenges/${challenge._id}/admin`;
  const flagsUrl = `${admin}/flagged-activities`;
  const since = now - DAY_MS;

  const [flagged, unusual, openFeedback, adminIds] = await Promise.all([
    ctx.db
      .query("activities")
      .withIndex("challengeFlagged", (q) => q.eq("challengeId", challenge._id).eq("flagged", true))
      .filter(notDeleted)
      .collect(),
    // Two days, so a day's points are complete, then only the new ones.
    findUnusual(ctx, challenge._id, { days: 2, minScore: SUS_REVIEW_SCORE, now }),
    ctx.db
      .query("feedback")
      .withIndex("challengeStatus", (q) => q.eq("challengeId", challenge._id).eq("status", "open"))
      .collect(),
    challengeAdminIds(ctx, challenge._id),
  ]);

  const flags = await Promise.all(
    flagged
      .sort((a, b) => (a.flaggedAt ?? 0) - (b.flaggedAt ?? 0))
      .map(async (activity) => {
        const [user, type] = await Promise.all([
          ctx.db.get(activity.userId),
          ctx.db.get(activity.activityTypeId),
        ]);
        const days = Math.floor((now - (activity.flaggedAt ?? now)) / DAY_MS);
        const waiting = days >= 1 ? ` (${count(days, "day")} ago)` : "";
        return {
          text: `${user?.name ?? user?.username ?? "Member"}, ${type?.name ?? "activity"}${waiting}`,
          detail: activity.flaggedReason?.slice(0, 140),
          href: `${flagsUrl}/${activity._id}`,
        };
      }),
  );
  const newUnusual = unusual
    .filter(({ activity }) => activity.createdAt >= since)
    .map(({ activity, participant, activityType, sus }) => ({
      text: `${participant.name ?? "Member"}, ${activityType?.name ?? "activity"}: sus score ${sus.score}`,
      detail: sus.reasons.join(", "),
      href: `${flagsUrl}/${activity.id}`,
    }));
  const newFeedback = openFeedback.filter((item) => item.createdAt >= since);

  let sent = 0;
  for (const adminId of adminIds) {
    const user = await ctx.db.get(adminId);
    if (!user?.email) continue;
    // A report about an admin is never shown to that admin.
    const feedback = newFeedback
      .filter((item) => item.reportedUserId !== adminId)
      .map((item) => ({ text: item.title ?? item.description.slice(0, 80), href: `${admin}/feedback` }));

    const parts = [
      flags.length && count(flags.length, "flag") + " waiting",
      newUnusual.length && `${newUnusual.length} unusual`,
      feedback.length && `${feedback.length} new feedback`,
    ].filter(Boolean);
    if (parts.length === 0) continue;

    await resend.sendEmail(ctx, {
      from: DEFAULT_FROM_EMAIL,
      to: user.email,
      subject: `${challenge.name}: ${parts.join(", ")}`,
      html: wrapEmailTemplate({
        headerTitle: escapeHtml(challenge.name),
        headerSubtitle: "Waiting for review",
        content: `${section("Flags waiting", flags, flagsUrl)}
          ${section("Unusual activities since yesterday", newUnusual, flagsUrl)}
          ${section("New feedback", feedback, `${admin}/feedback`)}
          <div style="text-align: center; margin: 28px 0 0;">${emailButton({ href: flagsUrl, label: "Review" })}</div>`,
        footerText: `You're receiving this because you help run ${escapeHtml(challenge.name)}.`,
      }),
    });
    sent++;
  }
  return sent;
}
