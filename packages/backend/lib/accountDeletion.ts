import type { Doc, Id, TableNames } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { deleteActivity } from "./activityWrites";

/** Rows removed per run, to stay well inside a transaction's limits. */
const BATCH = 200;
/** Each workout also takes its likes, comments and tags with it. */
const ACTIVITY_BATCH = 10;

const DELETED_POST = { title: "Deleted post", content: "This post was deleted." };

/** The storage ID of an uploaded profile photo, if that's where it lives. */
export function avatarMediaId(url: string | undefined): string | null {
  const id = url?.match(/^https:\/\/imagedelivery\.net\/[^/]+\/([^/]+)\//)?.[1];
  return id ? `cfi:${id}` : null;
}

/**
 * Hand a challenge to another admin, then to whoever joined first, so the rest
 * of its members can keep using it.
 */
export async function handOverChallenges(ctx: MutationCtx, userId: Id<"users">) {
  const created = await ctx.db
    .query("challenges")
    .withIndex("creatorId", (q) => q.eq("creatorId", userId))
    .collect();
  for (const challenge of created) {
    const others = (
      await ctx.db
        .query("userChallenges")
        .withIndex("challengeId", (q) => q.eq("challengeId", challenge._id))
        .collect()
    )
      .filter((row) => row.userId !== userId && !row.leftAt)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    const next = others.find((row) => row.role === "admin") ?? others[0];
    if (next) await ctx.db.patch(challenge._id, { creatorId: next.userId });
  }
}

/** Take the member off every leaderboard and list of winners straight away. */
export async function leaveEveryChallenge(ctx: MutationCtx, userId: Id<"users">) {
  const rows = await ctx.db
    .query("userChallenges")
    .withIndex("userId", (q) => q.eq("userId", userId))
    .collect();
  for (const row of rows) {
    await ctx.db.delete(row._id);
    const challenge = await ctx.db.get(row.challengeId);
    if (challenge?.winners?.some((winner) => winner.userId === userId)) {
      await ctx.db.patch(challenge._id, {
        winners: challenge.winners.filter((winner) => winner.userId !== userId),
      });
    }
  }
  return [...new Set(rows.map((row) => row.challengeId))];
}

async function removeRows(ctx: MutationCtx, rows: Array<{ _id: Id<TableNames> }>) {
  for (const row of rows) await ctx.db.delete(row._id);
  return rows.length;
}

async function removeComment(ctx: MutationCtx, id: Id<"comments">) {
  await removeRows(
    ctx,
    await ctx.db.query("commentLikes").withIndex("commentId", (q) => q.eq("commentId", id)).collect(),
  );
  await ctx.db.delete(id);
}

async function removeFeedback(ctx: MutationCtx, entry: Doc<"feedback">) {
  const replies = await ctx.db
    .query("comments")
    .withIndex("feedbackId", (q) => q.eq("feedbackId", entry._id))
    .collect();
  for (const reply of replies) await removeComment(ctx, reply._id);
  await ctx.db.delete(entry._id);
}

async function removeActivity(ctx: MutationCtx, activity: Doc<"activities">) {
  const activityId = activity._id;
  const comments = await ctx.db
    .query("comments")
    .withIndex("activityId", (q) => q.eq("activityId", activityId))
    .collect();
  for (const comment of comments) await removeComment(ctx, comment._id);
  for (const table of [
    "likes",
    "reposts",
    "activityTags",
    "flags",
    "activityFlagHistory",
    "activityExternalData",
  ] as const) {
    const rows = await ctx.db
      .query(table)
      .withIndex("activityId", (q) => q.eq("activityId", activityId))
      .collect();
    await removeRows(ctx, rows);
  }
  for (const file of activity.mediaIds ?? []) {
    if (await ctx.db.system.get(file)) await ctx.storage.delete(file);
  }
  await deleteActivity(ctx, activityId);
}

/** Replies from other people keep their thread, with the first post emptied. */
async function removeForumPost(ctx: MutationCtx, post: Doc<"forumPosts">) {
  const [upvotes, replies] = await Promise.all([
    ctx.db.query("forumPostUpvotes").withIndex("postId", (q) => q.eq("postId", post._id)).collect(),
    ctx.db.query("forumPosts").withIndex("parentPostId", (q) => q.eq("parentPostId", post._id)).collect(),
  ]);
  await removeRows(ctx, upvotes);
  if (replies.some((reply) => reply.userId !== post.userId)) {
    await ctx.db.patch(post._id, {
      content: DELETED_POST.content,
      ...(post.parentPostId ? {} : { title: DELETED_POST.title }),
      isPinned: false,
    });
  } else {
    await ctx.db.delete(post._id);
  }
}

type Batch = {
  /** Uploaded photos and videos to remove from storage. */
  media: string[];
  /** Challenges whose totals are still to be cleared. */
  challengeIds: Id<"challenges">[];
  done: boolean;
};

/** Delete one batch of what a deleted member left behind. */
export async function removeContentBatch(
  ctx: MutationCtx,
  userId: Id<"users">,
  challengeIds: Id<"challenges">[],
): Promise<Batch> {
  const more = (media: string[] = []): Batch => ({ media, challengeIds, done: false });

  const activities = await ctx.db
    .query("activities")
    .withIndex("userId", (q) => q.eq("userId", userId))
    .take(ACTIVITY_BATCH);
  if (activities.length) {
    for (const activity of activities) await removeActivity(ctx, activity);
    return more(activities.flatMap((a) => a.optimizedMediaIds ?? []));
  }

  const comments = await ctx.db
    .query("comments")
    .withIndex("userId", (q) => q.eq("userId", userId))
    .take(BATCH / 4);
  if (comments.length) {
    for (const comment of comments) await removeComment(ctx, comment._id);
    return more();
  }

  const posts = (
    await ctx.db.query("forumPosts").withIndex("userId", (q) => q.eq("userId", userId)).collect()
  ).filter((post) => post.content !== DELETED_POST.content);
  if (posts.length) {
    for (const post of posts.slice(0, BATCH / 10)) await removeForumPost(ctx, post);
    return more();
  }

  const reposts = await ctx.db
    .query("reposts")
    .withIndex("userId", (q) => q.eq("userId", userId))
    .take(BATCH / 4);
  if (reposts.length) {
    for (const repost of reposts) {
      const activity = await ctx.db.get(repost.activityId);
      if (activity?.repostCount) {
        await ctx.db.patch(activity._id, { repostCount: activity.repostCount - 1 });
      }
      await ctx.db.delete(repost._id);
    }
    return more();
  }

  for (const table of [
    "heartRateSettings",
    "likes",
    "commentLikes",
    "forumPostUpvotes",
    "notifications",
    "userAchievements",
    "userBadges",
    "memberships",
    "emailSends",
    "pushDevices",
    "pushDeliveries",
  ] as const) {
    const rows = await ctx.db
      .query(table)
      .withIndex("userId", (q) => q.eq("userId", userId))
      .take(BATCH);
    if (await removeRows(ctx, rows)) return more();
  }

  const others = [
    () => ctx.db.query("notifications").withIndex("actorId", (q) => q.eq("actorId", userId)).take(BATCH),
    () => ctx.db.query("follows").withIndex("followerId", (q) => q.eq("followerId", userId)).take(BATCH),
    () => ctx.db.query("follows").withIndex("followingId", (q) => q.eq("followingId", userId)).take(BATCH),
    () => ctx.db.query("blocks").withIndex("blockerBlocked", (q) => q.eq("blockerId", userId)).take(BATCH),
    () => ctx.db.query("blocks").withIndex("blockedId", (q) => q.eq("blockedId", userId)).take(BATCH),
    () => ctx.db.query("pokes").withIndex("pokerPokedChallenge", (q) => q.eq("pokerId", userId)).take(BATCH),
    () => ctx.db.query("pokes").withIndex("pokedId", (q) => q.eq("pokedId", userId)).take(BATCH),
    () => ctx.db.query("flags").withIndex("flaggerUserId", (q) => q.eq("flaggerUserId", userId)).take(BATCH),
    () => ctx.db.query("activityTags").withIndex("taggedUserChallenge", (q) => q.eq("taggedUserId", userId)).take(BATCH),
    () => ctx.db.query("challengeInvites").withIndex("userChallengeUnique", (q) => q.eq("userId", userId)).take(BATCH),
    () => ctx.db.query("invitations").withIndex("invitedUserId", (q) => q.eq("invitedUserId", userId)).take(BATCH),
  ];
  for (const read of others) {
    if (await removeRows(ctx, await read())) return more();
  }

  const feedback = [
    ...(await ctx.db.query("feedback").withIndex("userId", (q) => q.eq("userId", userId)).take(BATCH / 4)),
    ...(await ctx.db
      .query("feedback")
      .withIndex("reportedUserId", (q) => q.eq("reportedUserId", userId))
      .take(BATCH / 4)),
  ];
  if (feedback.length) {
    for (const entry of feedback) await removeFeedback(ctx, entry);
    return more();
  }

  // What's left is kept per challenge.
  const [challengeId, ...rest] = challengeIds;
  if (challengeId) await removeChallengeTotals(ctx, userId, challengeId);
  return { media: [], challengeIds: rest, done: rest.length === 0 };
}

async function removeChallengeTotals(
  ctx: MutationCtx,
  userId: Id<"users">,
  challengeId: Id<"challenges">,
) {
  await removeRows(
    ctx,
    await ctx.db
      .query("categoryPoints")
      .withIndex("challengeUserCategory", (q) => q.eq("challengeId", challengeId).eq("userId", userId))
      .collect(),
  );
  await removeRows(
    ctx,
    await ctx.db
      .query("weeklyCategoryPoints")
      .withIndex("challengeUserCategoryWeek", (q) =>
        q.eq("challengeId", challengeId).eq("userId", userId),
      )
      .collect(),
  );
  await removeRows(
    ctx,
    await ctx.db
      .query("userAffinities")
      .withIndex("challengeViewer", (q) => q.eq("challengeId", challengeId).eq("viewerUserId", userId))
      .collect(),
  );
  const members = await ctx.db
    .query("userChallenges")
    .withIndex("challengeId", (q) => q.eq("challengeId", challengeId))
    .collect();
  for (const member of members) {
    const affinity = await ctx.db
      .query("userAffinities")
      .withIndex("challengeViewerAuthor", (q) =>
        q.eq("challengeId", challengeId).eq("viewerUserId", member.userId).eq("authorUserId", userId),
      )
      .first();
    if (affinity) await ctx.db.delete(affinity._id);
  }
}
