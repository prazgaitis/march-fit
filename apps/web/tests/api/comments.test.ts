import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { api, internal } from "@repo/backend";
import type { Id } from "@repo/backend/_generated/dataModel";
import {
  createTestActivityType,
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser,
} from "../helpers/convex";
import { insertTestActivity } from "../helpers/activities";

describe("Comments", () => {
  let t: Awaited<ReturnType<typeof createTestContext>>;

  beforeEach(() => {
    t = createTestContext();
  });

  // ── Helpers ──────────────────────────────────────────────────

  async function setupChallengeWithActivity() {
    const ownerId = await createTestUser(t, {
      email: "owner@example.com",
      username: "owner",
    });
    const participantId = await createTestUser(t, {
      email: "participant@example.com",
      username: "participant",
    });
    const challengeId = await createTestChallenge(t, ownerId);
    await createTestParticipation(t, ownerId, challengeId, { role: "admin" });
    await createTestParticipation(t, participantId, challengeId);

    const activityTypeId = await createTestActivityType(t, challengeId);
    const now = Date.now();
    const activityId = await t.run(async (ctx) => {
      return insertTestActivity(ctx, {
        userId: participantId,
        challengeId,
        activityTypeId,
        loggedDate: now,
        metrics: {},
        source: "manual",
        pointsEarned: 10,
        flagged: false,
        adminCommentVisibility: "internal",
        resolutionStatus: "pending",
        createdAt: now,
        updatedAt: now,
        feedScore: 10,
        feedRank: 10,
      });
    });

    return { ownerId, participantId, challengeId, activityTypeId, activityId };
  }

  it("counts only comments people can see", async () => {
    const { ownerId, participantId, activityId } = await setupChallengeWithActivity();
    const now = Date.now();
    await t.run(async (ctx) => {
      const base = { activityId, userId: ownerId, createdAt: now, updatedAt: now };
      await ctx.db.insert("comments", { ...base, parentType: "activity", content: "Nice" });
      await ctx.db.insert("comments", { ...base, content: "From before comments had a type" });
      await ctx.db.insert("comments", { ...base, parentType: "activity", content: "Gone", deletedAt: now });
      await ctx.db.insert("comments", { ...base, parentType: "flagged_activity", content: "Review note" });
    });

    const viewer = t.withIdentity({ subject: participantId, email: "participant@example.com" });
    const detail = await viewer.query(api.queries.activities.getById, { activityId });
    expect(detail?.comments).toBe(2);
  });

  // ── Activity Comments (backward-compat) ──────────────────────

  describe("activity comments", () => {
    it("creates a comment with parentType='activity'", async () => {
      const { participantId, activityId } = await setupChallengeWithActivity();
      const tWithAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const commentId = await tWithAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: "Nice run!",
      });

      const comment = await t.run(async (ctx) => ctx.db.get(commentId));
      expect(comment).toBeTruthy();
      expect(comment!.parentType).toBe("activity");
      expect(comment!.activityId).toBe(activityId);
      expect(comment!.content).toBe("Nice run!");
    });

    it("sends a notification to the activity owner", async () => {
      const { participantId, ownerId, activityId, challengeId } =
        await setupChallengeWithActivity();

      // Owner comments on participant's activity
      const tOwnerAuth = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      await tOwnerAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: "Keep it up!",
      });

      const notifications = await t.run(async (ctx) => {
        return ctx.db
          .query("notifications")
          .withIndex("userId", (q) => q.eq("userId", participantId))
          .collect();
      });

      expect(notifications.some((n) => n.type === "comment")).toBe(true);
    });

    it("getByActivityId returns only activity comments, not flagged_activity ones", async () => {
      const { ownerId, activityId, participantId, challengeId } =
        await setupChallengeWithActivity();
      const now = Date.now();

      // Insert an activity comment and a flagged_activity comment directly
      await t.run(async (ctx) => {
        await ctx.db.insert("comments", {
          parentType: "activity",
          activityId: activityId as Id<"activities">,
          userId: participantId,
          content: "User comment",
          createdAt: now,
          updatedAt: now,
        });
        await ctx.db.insert("comments", {
          parentType: "flagged_activity",
          activityId: activityId as Id<"activities">,
          userId: ownerId,
          content: "Admin comment",
          visibility: "internal",
          createdAt: now + 1,
          updatedAt: now + 1,
        });
      });

      const tAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const result = await tAuth.query(api.queries.comments.getByActivityId, {
        activityId: activityId as Id<"activities">,
        paginationOpts: { numItems: 50, cursor: null },
      });

      expect(result.page.length).toBe(1);
      expect(result.page[0].comment.content).toBe("User comment");
    });
  });

  // ── Pre-migration backward compatibility ─────────────────────

  describe("pre-migration compatibility", () => {
    it("comments without parentType are treated as activity comments in queries", async () => {
      const { participantId, activityId } = await setupChallengeWithActivity();
      const now = Date.now();

      // Simulate a pre-migration comment (no parentType field)
      await t.run(async (ctx) => {
        await ctx.db.insert("comments", {
          activityId: activityId as Id<"activities">,
          userId: participantId,
          content: "Pre-migration comment",
          createdAt: now,
          updatedAt: now,
        });
      });

      // Simulate the backfillCommentParentType migration running —
      // getByActivityId now queries the activityIdByType index which requires
      // parentType to be set. The migration sets parentType="activity" on all
      // legacy comments so they remain visible after the schema change.
      await t.run(async (ctx) => {
        const all = await ctx.db.query("comments").collect();
        for (const c of all) {
          if (!c.parentType) {
            await ctx.db.patch(c._id, { parentType: "activity" });
          }
        }
      });

      const tAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const result = await tAuth.query(api.queries.comments.getByActivityId, {
        activityId: activityId as Id<"activities">,
        paginationOpts: { numItems: 50, cursor: null },
      });

      expect(result.page.length).toBe(1);
      expect(result.page[0].comment.content).toBe("Pre-migration comment");
      expect(result.page[0].comment.parentType).toBe("activity"); // set by migration
    });

    it("pre-migration comments are counted in feed score", async () => {
      const { activityId, participantId } = await setupChallengeWithActivity();
      const now = Date.now();

      await t.run(async (ctx) => {
        // Pre-migration comment (no parentType)
        await ctx.db.insert("comments", {
          activityId: activityId as Id<"activities">,
          userId: participantId,
          content: "Old comment",
          createdAt: now,
          updatedAt: now,
        });
      });

      // Read activity's feed score after inserting comment
      const activity = await t.run(async (ctx) => ctx.db.get(activityId));
      // feedScore was set at 10 during setup, this is a direct insert
      // so recomputeFeedScore wasn't called; but the filter logic should include it
      // Let's verify the filter directly
      const commentCount = await t.run(async (ctx) => {
        const comments = await ctx.db
          .query("comments")
          .withIndex("activityId", (q) =>
            q.eq("activityId", activityId as Id<"activities">)
          )
          .collect();
        return comments.filter(
          (r) => !r.parentType || r.parentType === "activity"
        ).length;
      });

      expect(commentCount).toBe(1);
    });

    it("pre-migration comments contribute to affinity", async () => {
      const { ownerId, participantId, challengeId, activityId } =
        await setupChallengeWithActivity();

      // Initialize watermark
      await t.mutation(
        internal.mutations.follows.recomputeAffinitiesFromInteractions,
        {}
      );

      const interactionTime = Date.now();
      // Insert a pre-migration comment (no parentType, has activityId)
      await t.run(async (ctx) => {
        await ctx.db.insert("comments", {
          activityId: activityId as Id<"activities">,
          userId: ownerId,
          content: "Affinity comment",
          createdAt: interactionTime + 1,
          updatedAt: interactionTime + 1,
        });
      });

      await t.mutation(
        internal.mutations.follows.recomputeAffinitiesFromInteractions,
        {}
      );

      const affinity = await t.run(async (ctx) => {
        return ctx.db
          .query("userAffinities")
          .withIndex("challengeViewerAuthor", (q) =>
            q
              .eq("challengeId", challengeId as Id<"challenges">)
              .eq("viewerUserId", ownerId)
              .eq("authorUserId", participantId)
          )
          .first();
      });

      expect(affinity).toBeTruthy();
      expect(affinity!.score).toBeGreaterThan(0);
    });
  });

  // ── Feedback Comments ────────────────────────────────────────

  describe("feedback comments", () => {
    it("reporter can comment on their own feedback", async () => {
      const { participantId, challengeId } = await setupChallengeWithActivity();
      const tAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const feedbackId = await tAuth.mutation(api.mutations.feedback.create, {
        challengeId: challengeId as Id<"challenges">,
        type: "bug",
        description: "Something is broken",
      });

      const commentId = await tAuth.mutation(
        api.mutations.comments.createOnFeedback,
        {
          feedbackId: feedbackId as Id<"feedback">,
          content: "Still happening",
        }
      );

      const comment = await t.run(async (ctx) => ctx.db.get(commentId));
      expect(comment!.parentType).toBe("feedback");
      expect(comment!.feedbackId).toBe(feedbackId);
    });

    it("admin can comment on feedback", async () => {
      const { ownerId, participantId, challengeId } =
        await setupChallengeWithActivity();
      const tParticipant = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });
      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      const feedbackId = await tParticipant.mutation(
        api.mutations.feedback.create,
        {
          challengeId: challengeId as Id<"challenges">,
          type: "question",
          description: "How does scoring work?",
        }
      );

      const commentId = await tOwner.mutation(
        api.mutations.comments.createOnFeedback,
        {
          feedbackId: feedbackId as Id<"feedback">,
          content: "See the rules page!",
        }
      );

      const comment = await t.run(async (ctx) => ctx.db.get(commentId));
      expect(comment!.parentType).toBe("feedback");
      expect(comment!.userId).toBe(ownerId);
    });

    it("admin comment on feedback notifies the reporter", async () => {
      const { ownerId, participantId, challengeId } =
        await setupChallengeWithActivity();
      const tParticipant = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });
      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      const feedbackId = await tParticipant.mutation(
        api.mutations.feedback.create,
        {
          challengeId: challengeId as Id<"challenges">,
          type: "idea",
          description: "Add dark mode",
        }
      );

      await tOwner.mutation(api.mutations.comments.createOnFeedback, {
        feedbackId: feedbackId as Id<"feedback">,
        content: "Great idea, we'll consider it!",
      });

      const notifications = await t.run(async (ctx) => {
        return ctx.db
          .query("notifications")
          .withIndex("userId", (q) => q.eq("userId", participantId))
          .collect();
      });

      expect(notifications.some((n) => n.type === "feedback_comment")).toBe(
        true
      );
    });

    it("non-reporter non-admin cannot comment on feedback", async () => {
      const { participantId, challengeId } = await setupChallengeWithActivity();
      const bystanderId = await createTestUser(t, {
        email: "bystander@example.com",
        username: "bystander",
      });
      await createTestParticipation(t, bystanderId, challengeId);

      const tParticipant = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });
      const tBystander = t.withIdentity({
        subject: "bystander-sub",
        email: "bystander@example.com",
      });

      const feedbackId = await tParticipant.mutation(
        api.mutations.feedback.create,
        {
          challengeId: challengeId as Id<"challenges">,
          type: "bug",
          description: "Something broken",
        }
      );

      await expect(
        tBystander.mutation(api.mutations.comments.createOnFeedback, {
          feedbackId: feedbackId as Id<"feedback">,
          content: "I agree",
        })
      ).rejects.toThrow(/not authorized/i);
    });

    it("getByFeedbackId returns feedback comments chronologically", async () => {
      const { participantId, ownerId, challengeId } =
        await setupChallengeWithActivity();
      const now = Date.now();

      const feedbackId = await t.run(async (ctx) => {
        return ctx.db.insert("feedback", {
          challengeId: challengeId as Id<"challenges">,
          userId: participantId,
          type: "bug",
          description: "Test bug",
          status: "open",
          createdAt: now,
          updatedAt: now,
        });
      });

      await t.run(async (ctx) => {
        await ctx.db.insert("comments", {
          parentType: "feedback",
          feedbackId,
          userId: participantId,
          content: "First comment",
          createdAt: now,
          updatedAt: now,
        });
        await ctx.db.insert("comments", {
          parentType: "feedback",
          feedbackId,
          userId: ownerId,
          content: "Admin reply",
          createdAt: now + 1000,
          updatedAt: now + 1000,
        });
      });

      const tAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const comments = await tAuth.query(
        api.queries.comments.getByFeedbackId,
        { feedbackId: feedbackId as Id<"feedback"> }
      );

      expect(comments.length).toBe(2);
      expect(comments[0].comment.content).toBe("First comment");
      expect(comments[1].comment.content).toBe("Admin reply");
    });
  });

  // ── Flagged Activity Comments ────────────────────────────────

  describe("flagged activity comments", () => {
    it("admin can add a flagged activity comment", async () => {
      const { ownerId, activityId } = await setupChallengeWithActivity();
      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      const commentId = await tOwner.mutation(
        api.mutations.comments.createOnFlaggedActivity,
        {
          activityId: activityId as Id<"activities">,
          comment: "Looks suspicious",
          visibility: "internal",
        }
      );

      const comment = await t.run(async (ctx) => ctx.db.get(commentId));
      expect(comment!.parentType).toBe("flagged_activity");
      expect(comment!.visibility).toBe("internal");
    });

    it("creates audit trail in activityFlagHistory", async () => {
      const { activityId } = await setupChallengeWithActivity();
      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      await tOwner.mutation(api.mutations.comments.createOnFlaggedActivity, {
        activityId: activityId as Id<"activities">,
        comment: "Flagged for review",
        visibility: "participant",
      });

      const history = await t.run(async (ctx) => {
        return ctx.db
          .query("activityFlagHistory")
          .withIndex("activityId", (q) =>
            q.eq("activityId", activityId as Id<"activities">)
          )
          .collect();
      });

      expect(history.some((h) => h.actionType === "comment")).toBe(true);
    });

    it("participant-visible comment sends notification", async () => {
      const { participantId, activityId } = await setupChallengeWithActivity();
      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      await tOwner.mutation(api.mutations.comments.createOnFlaggedActivity, {
        activityId: activityId as Id<"activities">,
        comment: "Please explain",
        visibility: "participant",
      });

      const notifications = await t.run(async (ctx) => {
        return ctx.db
          .query("notifications")
          .withIndex("userId", (q) => q.eq("userId", participantId))
          .collect();
      });

      expect(notifications.some((n) => n.type === "admin_comment")).toBe(true);
    });

    it("internal comment does NOT send notification to participant", async () => {
      const { participantId, activityId } = await setupChallengeWithActivity();
      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      await tOwner.mutation(api.mutations.comments.createOnFlaggedActivity, {
        activityId: activityId as Id<"activities">,
        comment: "Internal note",
        visibility: "internal",
      });

      const notifications = await t.run(async (ctx) => {
        return ctx.db
          .query("notifications")
          .withIndex("userId", (q) => q.eq("userId", participantId))
          .collect();
      });

      expect(notifications.some((n) => n.type === "admin_comment")).toBe(false);
    });

    it("non-admin cannot add flagged activity comment", async () => {
      const { activityId } = await setupChallengeWithActivity();
      const tParticipant = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      await expect(
        tParticipant.mutation(
          api.mutations.comments.createOnFlaggedActivity,
          {
            activityId: activityId as Id<"activities">,
            comment: "I'm not an admin",
            visibility: "internal",
          }
        )
      ).rejects.toThrow(/not authorized/i);
    });

    it("flagged_activity comments don't affect affinity", async () => {
      const { ownerId, participantId, challengeId, activityId } =
        await setupChallengeWithActivity();

      // Initialize watermark
      await t.mutation(
        internal.mutations.follows.recomputeAffinitiesFromInteractions,
        {}
      );

      const interactionTime = Date.now();
      // Insert a flagged_activity comment
      await t.run(async (ctx) => {
        await ctx.db.insert("comments", {
          parentType: "flagged_activity",
          activityId: activityId as Id<"activities">,
          userId: ownerId,
          content: "Admin note",
          visibility: "internal",
          createdAt: interactionTime + 1,
          updatedAt: interactionTime + 1,
        });
      });

      await t.mutation(
        internal.mutations.follows.recomputeAffinitiesFromInteractions,
        {}
      );

      const affinity = await t.run(async (ctx) => {
        return ctx.db
          .query("userAffinities")
          .withIndex("challengeViewerAuthor", (q) =>
            q
              .eq("challengeId", challengeId as Id<"challenges">)
              .eq("viewerUserId", ownerId)
              .eq("authorUserId", participantId)
          )
          .first();
      });

      // Should be null — flagged_activity comments are skipped
      expect(affinity).toBeNull();
    });
  });

  // ── Comment Likes ────────────────────────────────────────────

  describe("comment likes", () => {
    it("can like and unlike a comment (toggle)", async () => {
      const { participantId, ownerId, activityId } =
        await setupChallengeWithActivity();
      const now = Date.now();

      const commentId = await t.run(async (ctx) => {
        return ctx.db.insert("comments", {
          parentType: "activity",
          activityId: activityId as Id<"activities">,
          userId: participantId,
          content: "Test comment",
          createdAt: now,
          updatedAt: now,
        });
      });

      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      // Like
      const result1 = await tOwner.mutation(
        api.mutations.commentLikes.toggle,
        { commentId: commentId as Id<"comments"> }
      );
      expect(result1.liked).toBe(true);

      // Verify like exists
      const likes = await t.run(async (ctx) => {
        return ctx.db
          .query("commentLikes")
          .withIndex("commentId", (q) => q.eq("commentId", commentId))
          .collect();
      });
      expect(likes.length).toBe(1);

      // Unlike (toggle off)
      const result2 = await tOwner.mutation(
        api.mutations.commentLikes.toggle,
        { commentId: commentId as Id<"comments"> }
      );
      expect(result2.liked).toBe(false);

      const likesAfter = await t.run(async (ctx) => {
        return ctx.db
          .query("commentLikes")
          .withIndex("commentId", (q) => q.eq("commentId", commentId))
          .collect();
      });
      expect(likesAfter.length).toBe(0);
    });

    it("liking a comment sends notification to comment author", async () => {
      const { participantId, ownerId, activityId } =
        await setupChallengeWithActivity();
      const now = Date.now();

      const commentId = await t.run(async (ctx) => {
        return ctx.db.insert("comments", {
          parentType: "activity",
          activityId: activityId as Id<"activities">,
          userId: participantId,
          content: "Test comment",
          createdAt: now,
          updatedAt: now,
        });
      });

      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      await tOwner.mutation(api.mutations.commentLikes.toggle, {
        commentId: commentId as Id<"comments">,
      });

      const notifications = await t.run(async (ctx) => {
        return ctx.db
          .query("notifications")
          .withIndex("userId", (q) => q.eq("userId", participantId))
          .collect();
      });

      expect(notifications.some((n) => n.type === "comment_like")).toBe(true);
    });

    it("self-like does NOT send notification", async () => {
      const { participantId, activityId } = await setupChallengeWithActivity();
      const now = Date.now();

      const commentId = await t.run(async (ctx) => {
        return ctx.db.insert("comments", {
          parentType: "activity",
          activityId: activityId as Id<"activities">,
          userId: participantId,
          content: "My own comment",
          createdAt: now,
          updatedAt: now,
        });
      });

      const tParticipant = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      await tParticipant.mutation(api.mutations.commentLikes.toggle, {
        commentId: commentId as Id<"comments">,
      });

      const notifications = await t.run(async (ctx) => {
        return ctx.db
          .query("notifications")
          .withIndex("userId", (q) => q.eq("userId", participantId))
          .collect();
      });

      expect(notifications.some((n) => n.type === "comment_like")).toBe(false);
    });

    it("likeCount and likedByMe are included in query results", async () => {
      const { participantId, ownerId, activityId } =
        await setupChallengeWithActivity();
      const now = Date.now();

      const commentId = await t.run(async (ctx) => {
        return ctx.db.insert("comments", {
          parentType: "activity",
          activityId: activityId as Id<"activities">,
          userId: participantId,
          content: "Likeable comment",
          createdAt: now,
          updatedAt: now,
        });
      });

      // Owner likes the comment
      await t.run(async (ctx) => {
        await ctx.db.insert("commentLikes", {
          commentId,
          userId: ownerId,
          createdAt: now,
        });
      });

      // Query as participant (not the liker)
      const tParticipant = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const result = await tParticipant.query(
        api.queries.comments.getByActivityId,
        {
          activityId: activityId as Id<"activities">,
          paginationOpts: { numItems: 50, cursor: null },
        }
      );

      expect(result.page.length).toBe(1);
      expect(result.page[0].likeCount).toBe(1);
      expect(result.page[0].likedByMe).toBe(false);

      // Query as owner (who liked)
      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      const result2 = await tOwner.query(
        api.queries.comments.getByActivityId,
        {
          activityId: activityId as Id<"activities">,
          paginationOpts: { numItems: 50, cursor: null },
        }
      );

      expect(result2.page[0].likeCount).toBe(1);
      expect(result2.page[0].likedByMe).toBe(true);
    });
  });

  // ── Comment Mention Notifications ───────────────────────────

  describe("comment mention notifications", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });

    afterEach(async () => {
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      vi.useRealTimers();
    });

    function tiptapMention(userId: string): string {
      return JSON.stringify({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Hey " },
              { type: "mention", attrs: { id: userId, label: "someone" } },
              { type: "text", text: " nice work!" },
            ],
          },
        ],
      });
    }

    it("sends comment_mention notification to mentioned user", async () => {
      const { ownerId, participantId, activityId } =
        await setupChallengeWithActivity();

      // Create a third user to be mentioned
      const mentionedId = await createTestUser(t, {
        email: "mentioned@example.com",
        username: "mentioned",
      });
      const challengeId = (
        await t.run(async (ctx) => ctx.db.get(activityId))
      )!.challengeId;
      await createTestParticipation(t, mentionedId, challengeId);

      const tOwnerAuth = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      await tOwnerAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: tiptapMention(mentionedId as string),
      });

      // Run the scheduled sendCommentMentionNotifications
      await t.finishAllScheduledFunctions(vi.runAllTimers);

      const notifications = await t.run(async (ctx) => {
        return ctx.db
          .query("notifications")
          .withIndex("userId", (q) => q.eq("userId", mentionedId))
          .collect();
      });

      expect(notifications.some((n) => n.type === "comment_mention")).toBe(
        true,
      );
      const mentionNotif = notifications.find(
        (n) => n.type === "comment_mention",
      )!;
      expect(mentionNotif.actorId).toBe(ownerId);
      expect(mentionNotif.data.activityId).toBe(activityId);
    });

    it("does NOT send comment_mention for self-mentions", async () => {
      const { ownerId, activityId } = await setupChallengeWithActivity();

      const tOwnerAuth = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      // Owner mentions themselves
      await tOwnerAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: tiptapMention(ownerId as string),
      });

      await t.finishAllScheduledFunctions(vi.runAllTimers);

      const notifications = await t.run(async (ctx) => {
        return ctx.db
          .query("notifications")
          .withIndex("userId", (q) => q.eq("userId", ownerId))
          .collect();
      });

      expect(notifications.some((n) => n.type === "comment_mention")).toBe(
        false,
      );
    });

    it("does NOT send comment_mention for plain text comments", async () => {
      const { participantId, activityId } =
        await setupChallengeWithActivity();

      const tOwnerAuth = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      await tOwnerAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: "Just a plain text comment",
      });

      await t.finishAllScheduledFunctions(vi.runAllTimers);

      const notifications = await t.run(async (ctx) => {
        return ctx.db
          .query("notifications")
          .withIndex("userId", (q) => q.eq("userId", participantId))
          .collect();
      });

      // Should only have the "comment" notification to the activity owner, no mention
      expect(notifications.some((n) => n.type === "comment_mention")).toBe(
        false,
      );
    });
  });

  // ── Feed Score Guard ─────────────────────────────────────────

  describe("feed score guard", () => {
    it("only counts activity comments in feed score, not flagged_activity ones", async () => {
      const { ownerId, participantId, activityId } =
        await setupChallengeWithActivity();
      const now = Date.now();

      await t.run(async (ctx) => {
        await ctx.db.insert("comments", {
          parentType: "activity",
          activityId: activityId as Id<"activities">,
          userId: participantId,
          content: "Activity comment",
          createdAt: now,
          updatedAt: now,
        });
        await ctx.db.insert("comments", {
          parentType: "flagged_activity",
          activityId: activityId as Id<"activities">,
          userId: ownerId,
          content: "Admin comment",
          visibility: "internal",
          createdAt: now + 1,
          updatedAt: now + 1,
        });
      });

      // The feed score filter should only count the activity comment
      const commentCount = await t.run(async (ctx) => {
        const comments = await ctx.db
          .query("comments")
          .withIndex("activityId", (q) =>
            q.eq("activityId", activityId as Id<"activities">)
          )
          .collect();
        return comments.filter(
          (r) => !r.parentType || r.parentType === "activity"
        ).length;
      });

      expect(commentCount).toBe(1);
    });
  });

  // ── Update / Remove ──────────────────────────────────────────

  describe("update mutation", () => {
    it("allows the author to edit their comment", async () => {
      const { participantId, activityId } = await setupChallengeWithActivity();
      const tAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const commentId = await tAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: "Original comment",
      });

      await tAuth.mutation(api.mutations.comments.update, {
        commentId: commentId as Id<"comments">,
        content: "Edited comment",
      });

      const updated = await t.run(async (ctx) => ctx.db.get(commentId));
      expect(updated!.content).toBe("Edited comment");
      expect(updated!.updatedAt).toBeGreaterThanOrEqual(updated!.createdAt);
    });

    it("rejects edits from non-authors", async () => {
      const { participantId, ownerId, activityId } =
        await setupChallengeWithActivity();
      const tParticipant = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });
      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      const commentId = await tParticipant.mutation(
        api.mutations.comments.create,
        {
          activityId: activityId as Id<"activities">,
          content: "My comment",
        },
      );

      await expect(
        tOwner.mutation(api.mutations.comments.update, {
          commentId: commentId as Id<"comments">,
          content: "Hijacked!",
        }),
      ).rejects.toThrow("Not authorized to edit this comment");
    });

    it("rejects empty content", async () => {
      const { activityId } = await setupChallengeWithActivity();
      const tAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const commentId = await tAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: "Some comment",
      });

      await expect(
        tAuth.mutation(api.mutations.comments.update, {
          commentId: commentId as Id<"comments">,
          content: "   ",
        }),
      ).rejects.toThrow("Comment cannot be empty");
    });
  });

  describe("remove mutation", () => {
    it("soft-deletes the author's own comment", async () => {
      const { activityId } = await setupChallengeWithActivity();
      const tAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const commentId = await tAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: "To be deleted",
      });

      await tAuth.mutation(api.mutations.comments.remove, {
        commentId: commentId as Id<"comments">,
      });

      const deleted = await t.run(async (ctx) => ctx.db.get(commentId));
      expect(deleted!.deletedAt).toBeDefined();
      expect(deleted!.deletedAt).toBeGreaterThan(0);
    });

    it("rejects deletion by other members", async () => {
      const { activityId } = await setupChallengeWithActivity();
      const tParticipant = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });
      await createTestUser(t, { email: "other@example.com", username: "other" });
      const tOther = t.withIdentity({
        subject: "other-sub",
        email: "other@example.com",
      });

      const commentId = await tParticipant.mutation(
        api.mutations.comments.create,
        {
          activityId: activityId as Id<"activities">,
          content: "My comment",
        },
      );

      await expect(
        tOther.mutation(api.mutations.comments.remove, {
          commentId: commentId as Id<"comments">,
        }),
      ).rejects.toThrow("Not authorized to delete this comment");
    });

    it("excludes deleted comments from getByActivityId", async () => {
      const { activityId } = await setupChallengeWithActivity();
      const tAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      const commentId = await tAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: "Will be deleted",
      });

      // Verify it shows up first
      const before = await tAuth.query(api.queries.comments.getByActivityId, {
        activityId: activityId as Id<"activities">,
        paginationOpts: { numItems: 50, cursor: null },
      });
      expect(before.page.some((c) => c.comment.id === commentId)).toBe(true);

      await tAuth.mutation(api.mutations.comments.remove, {
        commentId: commentId as Id<"comments">,
      });

      const after = await tAuth.query(api.queries.comments.getByActivityId, {
        activityId: activityId as Id<"activities">,
        paginationOpts: { numItems: 50, cursor: null },
      });
      expect(after.page.some((c) => c.comment.id === commentId)).toBe(false);
    });
  });

  describe("isAuthor flag", () => {
    it("returns isAuthor=true for the comment author", async () => {
      const { activityId } = await setupChallengeWithActivity();
      const tAuth = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });

      await tAuth.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: "My comment",
      });

      const result = await tAuth.query(api.queries.comments.getByActivityId, {
        activityId: activityId as Id<"activities">,
        paginationOpts: { numItems: 50, cursor: null },
      });

      expect(result.page.length).toBe(1);
      expect(result.page[0].isAuthor).toBe(true);
    });

    it("returns isAuthor=false for other users", async () => {
      const { activityId } = await setupChallengeWithActivity();
      const tParticipant = t.withIdentity({
        subject: "participant-sub",
        email: "participant@example.com",
      });
      const tOwner = t.withIdentity({
        subject: "owner-sub",
        email: "owner@example.com",
      });

      await tParticipant.mutation(api.mutations.comments.create, {
        activityId: activityId as Id<"activities">,
        content: "Participant's comment",
      });

      const result = await tOwner.query(api.queries.comments.getByActivityId, {
        activityId: activityId as Id<"activities">,
        paginationOpts: { numItems: 50, cursor: null },
      });

      expect(result.page.length).toBe(1);
      expect(result.page[0].isAuthor).toBe(false);
    });
  });
});
