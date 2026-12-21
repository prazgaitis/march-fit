import { api } from "@repo/backend";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import {
  fetchAuthMutation as mutate,
  fetchAuthQuery,
} from "@/lib/server-auth";
import { homeData } from "@/lib/home/convex";
import { mobileJson } from "@/lib/home/http";
import { formatDateOnlyFromUtcMs } from "@/lib/date-only";
import {
  encodeForumContent,
  formatForumPreview,
  parseForumContent,
} from "./content";

type ForumAuthor = {
  id: string;
  username: string;
  name?: string | null;
  avatarUrl?: string | null;
};

type ForumPostRecord = {
  _id: string;
  challengeId: string;
  userId: string;
  title?: string;
  content: string;
  parentPostId?: string;
  isPinned: boolean;
  deletedAt?: number;
  createdAt: number;
  updatedAt: number;
};

type ForumListPage = {
  isDone: boolean;
  continueCursor: string;
  page: Array<{
    post: ForumPostRecord;
    user: ForumAuthor | null;
    upvoteCount: number;
    replyCount: number;
    upvotedByUser: boolean;
  }>;
};

type ForumAdminPage = {
  isDone: boolean;
  continueCursor: string;
  page: Array<{
    post: ForumPostRecord;
    user: ForumAuthor | null;
    upvoteCount: number;
    replyCount: number;
  }>;
};

type ForumPostDetail = {
  post: ForumPostRecord;
  user: ForumAuthor;
  upvoteCount: number;
  upvotedByUser: boolean;
  isAdmin: boolean;
  isAuthor: boolean;
  replies: Array<{
    post: ForumPostRecord;
    user: ForumAuthor | null;
    upvoteCount: number;
    upvotedByUser: boolean;
    isAuthor: boolean;
  }>;
};

type ActivityLinkSummary = {
  id: string;
  sport: string;
  points: number;
  authorName: string;
  authorUsername: string;
  day: string;
  createdAt: number;
};

const id = z.string().min(1).max(128);
const title = z.string().trim().min(1).max(200);
const bodyText = z.string().trim().min(1).max(10000);
const day = z.iso.date();
const mentionsField = z.array(id).max(20).optional();

const command = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["list", "adminList"]),
    cursor: z.string().optional(),
  }),
  z.object({ action: z.literal("members") }),
  z.object({
    action: z.enum(["detail", "upvote", "pin", "delete"]),
    postId: id,
  }),
  z.object({
    action: z.literal("create"),
    title,
    text: bodyText,
    mentions: mentionsField,
  }),
  z.object({
    action: z.literal("reply"),
    parentPostId: id,
    text: bodyText,
    mentions: mentionsField,
  }),
  z.object({
    action: z.literal("update"),
    postId: id,
    title: title.optional(),
    text: bodyText,
    mentions: mentionsField,
  }),
]);

const input = z.intersection(
  z.object({ challengeId: id, today: day }),
  command,
);

const q = api.queries;
const m = api.mutations;
const reject = (status = 400) => new Response(null, { status });

async function resolveMentionedMembers(
  challengeId: string,
  mentionIds: string[] | undefined,
): Promise<Array<{ id: string; username: string }> | null> {
  if (!mentionIds || mentionIds.length === 0) return [];
  const uniqueIds = Array.from(new Set(mentionIds));
  const resolved: Array<{ id: string; username: string } | null> =
    await Promise.all(
      uniqueIds.map((targetId) => homeData.member(challengeId, targetId)),
    );
  if (resolved.some((member) => !member)) {
    return null;
  }
  return resolved.map((member) => ({
    id: member!.id,
    username: member!.username,
  }));
}

async function resolveActivityLinks(
  challengeId: string,
  activityIds: string[],
): Promise<Map<string, ActivityLinkSummary>> {
  const map = new Map<string, ActivityLinkSummary>();
  const unique = Array.from(new Set(activityIds)).slice(0, 10);
  if (unique.length === 0) return map;

  const rows = await Promise.all(
    unique.map((activityId) =>
      fetchAuthQuery<FunctionReturnType<typeof q.activities.getById>>(
        q.activities.getById,
        { activityId },
      ).catch(() => null),
    ),
  );

  for (const row of rows) {
    if (!row || row.challenge.id !== challengeId) continue;
    map.set(row.activity._id, {
      id: row.activity._id,
      sport: row.activityType.name,
      points: row.activity.pointsEarned,
      authorName: row.user.name || row.user.username,
      authorUsername: row.user.username,
      day: formatDateOnlyFromUtcMs(row.activity.loggedDate),
      createdAt: row.activity.createdAt,
    });
  }

  return map;
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return reject(415);
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return reject(403);
  }

  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return reject(400);
  }

  const a = parsed.data;
  const { challengeId, today } = a;

  try {
    const viewer = await getCurrentUser(true);
    if (!viewer) return reject(401);

    const ctx = await homeData.context(today);
    const live = ctx.challenge?.id === challengeId;
    const inHistory = ctx.history?.some((c) => c.id === challengeId) ?? false;
    if (!live && !inHistory) {
      return reject(403);
    }

    const userId = ctx.account;

    switch (a.action) {
      case "members": {
        const people = await fetchAuthQuery(q.participations.getMentionable, {
          challengeId,
        });
        return mobileJson({ people });
      }

      case "list": {
        const [result, admin] = await Promise.all([
          fetchAuthQuery<ForumListPage>(q.forumPosts.listByChallenge, {
            challengeId,
            paginationOpts: { numItems: 20, cursor: a.cursor ?? null },
          }),
          fetchAuthQuery<{ isAdmin: boolean }>(
            q.participations.isUserChallengeAdmin,
            { challengeId },
          ),
        ]);

        return mobileJson({
          cursor: result.isDone ? null : result.continueCursor,
          isAdmin: admin.isAdmin,
          items: result.page
            .filter((item) => item.user !== null)
            .map((item) => ({
              id: item.post._id,
              title: item.post.title ?? "",
              preview: formatForumPreview(item.post.content),
              isPinned: item.post.isPinned,
              createdAt: item.post.createdAt,
              updatedAt: item.post.updatedAt,
              upvotes: item.upvoteCount,
              upvoted: item.upvotedByUser,
              replies: item.replyCount,
              author: item.user!,
              mine: item.post.userId === userId,
            })),
        });
      }

      case "adminList": {
        const admin = await fetchAuthQuery<{ isAdmin: boolean }>(
          q.participations.isUserChallengeAdmin,
          { challengeId },
        );
        if (!admin.isAdmin) return reject(403);

        const result = await fetchAuthQuery<ForumAdminPage>(
          q.forumPosts.listForAdmin,
          {
            challengeId,
            paginationOpts: { numItems: 30, cursor: a.cursor ?? null },
          },
        );

        return mobileJson({
          cursor: result.isDone ? null : result.continueCursor,
          items: result.page
            .filter((item) => item.user !== null)
            .map((item) => ({
              id: item.post._id,
              title: item.post.title ?? "(no title)",
              preview: formatForumPreview(item.post.content),
              isPinned: item.post.isPinned,
              deletedAt: item.post.deletedAt ?? null,
              createdAt: item.post.createdAt,
              updatedAt: item.post.updatedAt,
              upvotes: item.upvoteCount,
              replies: item.replyCount,
              author: item.user!,
            })),
        });
      }

      case "create": {
        const members = await resolveMentionedMembers(challengeId, a.mentions);
        if (!members) return reject(403);

        const content = encodeForumContent(a.text, members);
        const postId = await mutate<string>(m.forumPosts.create, {
          challengeId,
          title: a.title,
          content,
        });
        return mobileJson({ postId });
      }

      case "reply": {
        const parent = await fetchAuthQuery<ForumPostDetail | null>(
          q.forumPosts.getById,
          { postId: a.parentPostId },
        );
        if (
          !parent ||
          parent.post.challengeId !== challengeId ||
          parent.post.parentPostId
        ) {
          return reject(404);
        }

        const members = await resolveMentionedMembers(challengeId, a.mentions);
        if (!members) return reject(403);

        const content = encodeForumContent(a.text, members);
        const postId = await mutate<string>(m.forumPosts.create, {
          challengeId,
          parentPostId: a.parentPostId,
          content,
        });
        return mobileJson({ postId });
      }

      case "detail": {
        const row = await fetchAuthQuery<ForumPostDetail | null>(
          q.forumPosts.getById,
          { postId: a.postId },
        );
        if (
          !row ||
          row.post.challengeId !== challengeId ||
          row.post.parentPostId
        ) {
          return reject(404);
        }

        const parsedPost = parseForumContent(row.post.content);
        const parsedReplies = row.replies
          .filter((reply) => reply.user !== null)
          .map((reply) => ({
            reply,
            parsed: parseForumContent(reply.post.content),
          }));

        const allActivityIds = [
          ...parsedPost.activityIds,
          ...parsedReplies.flatMap((entry) => entry.parsed.activityIds),
        ];
        const activityMap = await resolveActivityLinks(
          challengeId,
          allActivityIds,
        );

        return mobileJson({
          isAdmin: row.isAdmin,
          post: {
            id: row.post._id,
            title: row.post.title ?? "",
            body: parsedPost.body,
            parts: parsedPost.parts,
            activityLinks: parsedPost.activityIds
              .map((actId) => activityMap.get(actId))
              .filter((v): v is ActivityLinkSummary => v !== undefined),
            isPinned: row.post.isPinned,
            createdAt: row.post.createdAt,
            updatedAt: row.post.updatedAt,
            upvotes: row.upvoteCount,
            upvoted: row.upvotedByUser,
            mine: row.isAuthor,
            canEdit: row.isAuthor || row.isAdmin,
            canDelete: row.isAuthor || row.isAdmin,
            canPin: row.isAdmin,
            author: row.user,
          },
          replies: parsedReplies.map(({ reply, parsed: rParsed }) => ({
            id: reply.post._id,
            body: rParsed.body,
            parts: rParsed.parts,
            activityLinks: rParsed.activityIds
              .map((actId) => activityMap.get(actId))
              .filter((v): v is ActivityLinkSummary => v !== undefined),
            createdAt: reply.post.createdAt,
            updatedAt: reply.post.updatedAt,
            upvotes: reply.upvoteCount,
            upvoted: reply.upvotedByUser,
            mine: reply.isAuthor,
            canEdit: reply.isAuthor || row.isAdmin,
            canDelete: reply.isAuthor || row.isAdmin,
            author: reply.user!,
          })),
        });
      }

      case "upvote": {
        const target = await fetchAuthQuery<ForumPostDetail | null>(
          q.forumPosts.getById,
          { postId: a.postId },
        );
        if (!target || target.post.challengeId !== challengeId) {
          return reject(404);
        }
        return mobileJson(
          await mutate(m.forumPosts.toggleUpvote, { postId: a.postId }),
        );
      }

      case "pin": {
        const target = await fetchAuthQuery<ForumPostDetail | null>(
          q.forumPosts.getById,
          { postId: a.postId },
        );
        if (
          !target ||
          target.post.challengeId !== challengeId ||
          target.post.parentPostId
        ) {
          return reject(404);
        }
        if (!target.isAdmin) {
          return reject(403);
        }
        return mobileJson(
          await mutate(m.forumPosts.togglePin, { postId: a.postId }),
        );
      }

      case "update": {
        const target = await fetchAuthQuery<ForumPostDetail | null>(
          q.forumPosts.getById,
          { postId: a.postId },
        );
        if (!target || target.post.challengeId !== challengeId) {
          return reject(404);
        }
        if (!target.isAuthor && !target.isAdmin) {
          return reject(403);
        }

        const members = await resolveMentionedMembers(challengeId, a.mentions);
        if (!members) return reject(403);

        const content = encodeForumContent(a.text, members);
        const updateArgs: {
          postId: string;
          content: string;
          title?: string;
        } = {
          postId: a.postId,
          content,
        };
        if (!target.post.parentPostId && a.title !== undefined) {
          updateArgs.title = a.title;
        }

        await mutate(m.forumPosts.update, updateArgs);
        return mobileJson({ ok: true, postId: a.postId });
      }

      case "delete": {
        const target = await fetchAuthQuery<ForumPostDetail | null>(
          q.forumPosts.getById,
          { postId: a.postId },
        );
        if (!target || target.post.challengeId !== challengeId) {
          return reject(404);
        }
        if (!target.isAuthor && !target.isAdmin) {
          return reject(403);
        }

        await mutate(m.forumPosts.remove, { postId: a.postId });
        return mobileJson({ ok: true, postId: a.postId });
      }
    }
  } catch {
    return reject(422);
  }
}
