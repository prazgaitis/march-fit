import { api } from "@repo/backend";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import {
  fetchAuthAction,
  fetchAuthMutation as mutate,
  fetchAuthQuery,
} from "@/lib/server-auth";
import { homeData } from "@/lib/home/convex";
import { mobileJson } from "@/lib/home/http";
import { activityNoteFields } from "@/lib/rich-text-utils";
import { getOptimizedMediaUrl, resolveMediaIds } from "@/lib/media-optimizer";
import { formatDateOnlyFromUtcMs } from "@/lib/date-only";

type Person = {
  id: string;
  name?: string;
  username: string;
  avatarUrl?: string;
};
type Notice = {
  id: string;
  type: string;
  actor: Person;
  readAt?: number;
  createdAt: number;
  data?: {
    activityId?: string;
    challengeId?: string;
    feedbackId?: string;
    postId?: string;
    parentPostId?: string;
  };
};
type ThreadPage = {
  isDone: boolean;
  continueCursor: string;
  page: Array<{
    comment: { id: string; content: string };
    author: Person;
    likeCount: number;
    likedByMe: boolean;
    isAuthor: boolean;
  }>;
};
type Feedback = {
  id: string;
  type: "bug" | "question" | "idea" | "other" | "report";
  title?: string;
  description: string;
  status: "open" | "fixed";
  createdAt: number;
  reporter: Person | null;
};
type FeedbackReply = {
  comment: { id: string; content: string; createdAt: string };
  author: Person;
};
type Sport = {
  _id: string;
  name: string;
  kind?: string;
  isNegative: boolean;
  scoringConfig?: { unit?: string };
};
const id = z.string().min(1).max(128);
const text = z.string().trim().min(1).max(2000);
const day = z.iso.date();
const command = z.discriminatedUnion("action", [
  z.object({
    action: z.enum([
      "notifications",
      "read",
      "following",
      "members",
      "upload",
      "feedback",
    ]),
  }),
  z.object({ action: z.enum(["poke", "follow"]), userId: id }),
  z.object({ action: z.enum(["like", "likers", "detail"]), activityId: id }),
  z.object({
    action: z.literal("comments"),
    activityId: id,
    cursor: z.string().optional(),
  }),
  z.object({
    action: z.enum(["deleteComment", "likeComment"]),
    activityId: id,
    commentId: id,
  }),
  z.object({
    action: z.literal("comment"),
    activityId: id,
    text,
    mention: id.optional(),
  }),
  z.object({ action: z.literal("flag"), activityId: id, text }),
  z.object({
    action: z.literal("report"),
    target: z.enum(["comment", "forum_post", "person"]),
    targetId: id,
    text,
  }),
  z.object({
    action: z.literal("sendFeedback"),
    type: z.enum(["bug", "question", "idea", "other"]),
    text,
  }),
  z.object({
    action: z.enum(["feedbackReplies", "adminFeedback"]),
    feedbackId: id,
  }),
  z.object({ action: z.literal("replyFeedback"), feedbackId: id, text }),
  z.object({ action: z.literal("types"), day }),
  z.object({
    action: z.literal("log"),
    day,
    typeId: id,
    value: z.number().positive().optional(),
    notes: text.optional(),
    photo: z
      .string()
      .regex(/^cfi:[a-zA-Z0-9-]+$/)
      .optional(),
    tags: z.array(id).max(10),
  }),
]);
const input = z.intersection(
  z.object({ challengeId: id, today: day }),
  command,
);
const q = api.queries;
const m = api.mutations;
const feedbackItem = (f: Feedback) => ({
  id: f.id,
  type: f.type,
  title: f.title,
  text: f.description,
  fixed: f.status === "fixed",
  createdAt: f.createdAt,
});
const reject = (status = 400) => new Response(null, { status });

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reject(415);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return reject(403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reject();
  const a = parsed.data;
  const { challengeId, today } = a;
  try {
    const viewer = await getCurrentUser(true);
    if (!viewer) return reject(401);
    const ctx = await homeData.context(today);
    const live = ctx.challenge?.id === challengeId;
    if (!live && !ctx.history.some((c) => c.id === challengeId))
      return reject(403);
    const userId = ctx.account;
    const member = (target: string) => homeData.member(challengeId, target);
    switch (a.action) {
      case "notifications": {
        const rows = await fetchAuthQuery<Notice[]>(q.notifications.getByUser, {
          userId,
          limit: 50,
        });
        return mobileJson({
          items: rows.map((n) => ({
            id: n.id,
            type: n.type,
            actor: n.actor,
            unread: !n.readAt,
            createdAt: n.createdAt,
            threadId: n.type.startsWith("forum_")
              ? (n.data?.parentPostId ?? n.data?.postId)
              : undefined,
            feedbackId: n.data?.feedbackId,
            activityId: n.data?.activityId,
            challengeId: n.data?.challengeId,
          })),
        });
      }
      case "read":
        return mobileJson(
          await mutate(m.notifications.markAllAsRead, { userId }),
        );
      case "members":
        return mobileJson({
          people: await fetchAuthQuery(q.participations.getMentionable, {
            challengeId,
          }),
        });
      case "following":
        return mobileJson({
          ids: await fetchAuthQuery(q.follows.getFollowingIds, {}),
        });
      case "feedback": {
        const { items } = await fetchAuthQuery<{ items: Feedback[] }>(
          q.feedback.listByChallenge,
          { challengeId },
        );
        return mobileJson({
          items: items.map(feedbackItem),
        });
      }
      case "adminFeedback": {
        // The query refuses anyone who isn't a challenge admin.
        const { items } = await fetchAuthQuery<{ items: Feedback[] }>(
          q.feedback.listForAdmin,
          { challengeId },
        );
        const found = items.find((f) => f.id === a.feedbackId);
        if (!found) return reject(404);
        return mobileJson({ ...feedbackItem(found), from: found.reporter });
      }
      case "sendFeedback": {
        const build = Number(request.headers.get("x-march-build"));
        await mutate(m.feedback.create, {
          challengeId,
          type: a.type,
          description: build ? `${a.text}\n\niPhone app, build ${build}` : a.text,
        });
        return mobileJson({ ok: true });
      }
      case "report":
        return mobileJson(
          await mutate(m.reports.create, {
            challengeId,
            target: a.target,
            targetId: a.targetId,
            reason: a.text,
          }),
        );
      case "feedbackReplies": {
        const replies = await fetchAuthQuery<FeedbackReply[]>(
          q.comments.getByFeedbackId,
          { feedbackId: a.feedbackId },
        );
        return mobileJson({
          items: replies.map(({ comment, author }) => ({
            id: comment.id,
            text: comment.content,
            author,
            createdAt: Date.parse(comment.createdAt),
          })),
        });
      }
      case "replyFeedback":
        await mutate(m.comments.createOnFeedback, {
          feedbackId: a.feedbackId,
          content: a.text,
        });
        return mobileJson({ ok: true });
      case "follow":
      case "poke":
        if (a.userId === userId || !(await member(a.userId)))
          return reject(403);
        return mobileJson(
          a.action === "poke"
            ? await mutate(m.pokes.poke, { userId: a.userId, challengeId })
            : await mutate(m.follows.toggle, { userId: a.userId }),
        );
      case "upload":
        if (!live) return reject(403);
        return mobileJson(
          await fetchAuthAction(
            api.actions.cloudflareMedia.createDirectUploadUrl,
            { kind: "image" },
          ),
        );
      case "types":
      case "log": {
        if (
          !live ||
          !ctx.challenge ||
          a.day < ctx.challenge.start ||
          a.day > today ||
          a.day > ctx.challenge.end
        )
          return reject(403);
        const types = await fetchAuthQuery<Sport[]>(
          q.activityTypes.getVisibleByChallengeId,
          { challengeId, todayDateMs: Date.parse(a.day) },
        );
        const options = types
          .filter(
            (t) => t.kind !== "bonus" && !t.isNegative && t.kind !== "penalty",
          )
          .map((t) => ({
            id: t._id,
            name: t.name,
            unit: t.scoringConfig?.unit || null,
          }));
        if (a.action === "types") return mobileJson({ options });
        const type = options.find((t) => t.id === a.typeId);
        if (!type || (type.unit && !a.value)) return reject();
        if (
          a.tags.length &&
          !(await Promise.all(a.tags.map(member))).every(Boolean)
        )
          return reject(403);
        return mobileJson(
          await mutate(m.activities.log, {
            challengeId,
            source: "manual",
            activityTypeId: type.id,
            loggedDate: a.day,
            metrics: type.unit ? { [type.unit]: a.value } : {},
            notes: a.notes,
            taggedUserIds: a.tags,
            optimizedMediaIds: a.photo ? [a.photo] : undefined,
          }),
        );
      }
    }
    const { activityId } = a;
    const row = await fetchAuthQuery<
      FunctionReturnType<typeof q.activities.getById>
    >(q.activities.getById, { activityId });
    if (!row || row.challenge.id !== challengeId) return reject(404);
    switch (a.action) {
      case "detail": {
        const act = row.activity;
        const photos = resolveMediaIds(act).map((media) =>
          getOptimizedMediaUrl(media, "full"),
        );
        const bonuses = act.triggeredBonuses ?? [];
        return mobileJson({
          author: row.user,
          sport: row.activityType.name,
          day: formatDateOnlyFromUtcMs(act.loggedDate),
          ...activityNoteFields(act.notes),
          source: act.source,
          points: act.pointsEarned,
          bonuses,
          owner: row.isOwner,
          metrics: Object.entries(act.metrics ?? {})
            .filter(([, v]) => typeof v === "number")
            .map(([key, value]) => ({ key, value })),
          photos: photos.length
            ? photos
            : row.mediaUrls.length
              ? row.mediaUrls
              : act.imageUrl
                ? [act.imageUrl]
                : [],
        });
      }
      case "like":
        return mobileJson(await mutate(m.likes.toggle, { activityId }));
      case "likers":
        return mobileJson({
          people: await fetchAuthQuery(q.likes.getLikers, { activityId }),
        });
      case "flag":
        return mobileJson(
          await mutate(m.activities.flagActivity, {
            activityId,
            reason: a.text,
          }),
        );
      case "comments": {
        const [result, admin] = await Promise.all([
          fetchAuthQuery<ThreadPage>(q.comments.getByActivityId, {
            activityId,
            paginationOpts: { numItems: 30, cursor: a.cursor ?? null },
          }),
          fetchAuthQuery<{ isAdmin: boolean }>(q.participations.isUserChallengeAdmin, {
            challengeId,
          }),
        ]);
        return mobileJson({
          cursor: result.isDone ? null : result.continueCursor,
          items: result.page.map((c) => ({
            id: c.comment.id,
            author: c.author,
            ...activityNoteFields(c.comment.content),
            likes: c.likeCount,
            liked: c.likedByMe,
            mine: c.isAuthor,
            canDelete: c.isAuthor || admin.isAdmin,
          })),
        });
      }
      case "comment": {
        const target = a.mention ? await member(a.mention) : null;
        if (a.mention && !target) return reject(403);
        const content = JSON.stringify({
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                ...(target
                  ? [
                      {
                        type: "mention",
                        attrs: { id: target.id, label: "@" + target.username },
                      },
                    ]
                  : []),
                { type: "text", text: (target ? " " : "") + a.text },
              ],
            },
          ],
        });
        await mutate(m.comments.create, { activityId, content });
        return mobileJson({ ok: true });
      }
      case "deleteComment":
      case "likeComment": {
        const args = { commentId: a.commentId, activityId };
        await mutate(
          a.action === "likeComment"
            ? m.commentLikes.toggle
            : m.comments.remove,
          args,
        );
        return mobileJson({ ok: true });
      }
    }
  } catch {
    return reject(422);
  }
}
