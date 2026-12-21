import { beforeEach, describe, expect, test, vi } from "vitest";
import { POST } from "@/app/api/v1/forum/route";
import { fetchAuthMutation, fetchAuthQuery } from "@/lib/server-auth";
import { getCurrentUser } from "@/lib/auth";

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ _id: "viewer" })),
}));

vi.mock("@/lib/server-auth", () => ({
  fetchAuthMutation: vi.fn(),
  fetchAuthQuery: vi.fn(),
  fetchAuthAction: vi.fn(),
}));

const query = vi.mocked(fetchAuthQuery);
const mutation = vi.mocked(fetchAuthMutation);

const send = (
  action: string,
  args: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) =>
  POST(
    new Request("https://www.march.fit/api/v1/forum", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://www.march.fit",
        ...headers,
      },
      body: JSON.stringify({
        action,
        today: "2027-03-12",
        challengeId: "live",
        ...args,
      }),
    }),
  );

const makePost = (overrides: Record<string, unknown> = {}) => ({
  _id: "post_1",
  challengeId: "live",
  userId: "viewer",
  title: "Welcome thread",
  content: JSON.stringify({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Hello " },
          {
            type: "mention",
            attrs: { id: "runner", label: "@alex", username: "alex" },
          },
          {
            type: "text",
            text: " check https://www.march.fit/challenges/live/activities/act_1",
          },
        ],
      },
    ],
  }),
  isPinned: false,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  ...overrides,
});

const author = {
  id: "viewer",
  username: "paul",
  name: "Paul",
  avatarUrl: null,
};

beforeEach(() => {
  query.mockReset().mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [{ id: "past" }],
  });
  mutation.mockReset();
});

describe("POST /api/v1/forum", () => {
  test("rejects non-JSON content type and cross-origin requests", async () => {
    const badType = await POST(
      new Request("https://www.march.fit/api/v1/forum", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "{}",
      }),
    );
    expect(badType.status).toBe(415);

    const badOrigin = await send(
      "list",
      {},
      { Origin: "https://evil.example.com" },
    );
    expect(badOrigin.status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });

  test("requires authentication", async () => {
    vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
    expect((await send("list")).status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  test("enforces challenge membership", async () => {
    expect((await send("list", { challengeId: "unjoined" })).status).toBe(403);
    expect(mutation).not.toHaveBeenCalled();
  });

  test("lists paginated threads with preview and admin flag", async () => {
    query
      .mockResolvedValueOnce({
        isDone: false,
        continueCursor: "next_cursor",
        page: [
          {
            post: makePost({ isPinned: true }),
            user: author,
            upvoteCount: 4,
            replyCount: 2,
            upvotedByUser: true,
          },
        ],
      })
      .mockResolvedValueOnce({ isAdmin: true });

    const res = await send("list");
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.cursor).toBe("next_cursor");
    expect(data.isAdmin).toBe(true);
    expect(data.items).toHaveLength(1);
    expect(data.items[0]).toMatchObject({
      id: "post_1",
      title: "Welcome thread",
      isPinned: true,
      upvotes: 4,
      upvoted: true,
      replies: 2,
      mine: true,
    });
    expect(data.items[0].preview).toContain("Hello @alex");
  });

  test("blocks non-admins from adminList and allows admins", async () => {
    query.mockResolvedValueOnce({ isAdmin: false });
    expect((await send("adminList")).status).toBe(403);

    query
      .mockReset()
      .mockResolvedValueOnce({
        account: "viewer",
        challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
        history: [],
      })
      .mockResolvedValueOnce({ isAdmin: true })
      .mockResolvedValueOnce({
        isDone: true,
        continueCursor: "",
        page: [
          {
            post: makePost({ deletedAt: 1_700_000_010_000 }),
            user: author,
            upvoteCount: 1,
            replyCount: 0,
          },
        ],
      });

    const res = await send("adminList");
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.cursor).toBeNull();
    expect(data.items[0].deletedAt).toBe(1_700_000_010_000);
  });

  test("detail enforces challenge scoping, parses mentions, and resolves only same-challenge activity links", async () => {
    query.mockResolvedValueOnce({
      post: makePost({ challengeId: "other" }),
      user: author,
      upvoteCount: 0,
      upvotedByUser: false,
      isAdmin: false,
      isAuthor: false,
      replies: [],
    });
    expect((await send("detail", { postId: "post_other" })).status).toBe(404);

    query
      .mockReset()
      .mockResolvedValueOnce({
        account: "viewer",
        challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
        history: [],
      })
      .mockResolvedValueOnce({
        post: makePost({
          content:
            "Great run https://www.march.fit/challenges/live/activities/act_1 and other /challenges/other/activities/act_other",
        }),
        user: author,
        upvoteCount: 3,
        upvotedByUser: false,
        isAdmin: false,
        isAuthor: true,
        replies: [
          {
            post: makePost({
              _id: "reply_1",
              parentPostId: "post_1",
              title: undefined,
              userId: "runner",
            }),
            user: { id: "runner", username: "alex", name: "Alex", avatarUrl: null },
            upvoteCount: 1,
            upvotedByUser: true,
            isAuthor: false,
          },
        ],
      })
      // act_1 (same challenge)
      .mockResolvedValueOnce({
        activity: {
          _id: "act_1",
          pointsEarned: 12.5,
          loggedDate: Date.UTC(2027, 2, 12),
          createdAt: 1_700_000_000_000,
        },
        challenge: { id: "live" },
        activityType: { name: "Running" },
        user: { username: "alex", name: "Alex" },
      })
      // act_other (different challenge -> must be filtered out)
      .mockResolvedValueOnce({
        activity: {
          _id: "act_other",
          pointsEarned: 99,
          loggedDate: Date.UTC(2027, 2, 12),
          createdAt: 1_700_000_000_000,
        },
        challenge: { id: "other" },
        activityType: { name: "Cycling" },
        user: { username: "eve", name: "Eve" },
      });

    const res = await send("detail", { postId: "post_1" });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.post.activityLinks).toEqual([
      {
        id: "act_1",
        sport: "Running",
        points: 12.5,
        authorName: "Alex",
        authorUsername: "alex",
        day: "2027-03-12",
        createdAt: 1_700_000_000_000,
      },
    ]);
    expect(data.replies[0].parts).toEqual([
      { text: "Hello " },
      { text: "@alex", userId: "runner" },
      {
        text: " check https://www.march.fit/challenges/live/activities/act_1",
      },
    ]);
    expect(data.replies[0].canEdit).toBe(false);
    expect(data.post.canEdit).toBe(true);
    expect(data.post.canPin).toBe(false);
  });

  test("create verifies mentioned members and encodes Tiptap mention nodes", async () => {
    query.mockResolvedValueOnce(null);
    const outsiderRes = await send("create", {
      title: "Hi",
      text: "Hey @stranger",
      mentions: ["outsider"],
    });
    expect(outsiderRes.status).toBe(403);
    expect(mutation).not.toHaveBeenCalled();

    query
      .mockReset()
      .mockResolvedValueOnce({
        account: "viewer",
        challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
        history: [],
      })
      .mockResolvedValueOnce({ id: "runner", username: "alex" });
    mutation.mockResolvedValueOnce("new_post_id");

    const okRes = await send("create", {
      title: "Group Run",
      text: "Hey @alex want to join?",
      mentions: ["runner"],
    });
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ postId: "new_post_id" });
    const content = JSON.parse(String(mutation.mock.calls[0][1].content));
    expect(content.content[0].content).toEqual([
      { type: "text", text: "Hey " },
      {
        type: "mention",
        attrs: { id: "runner", label: "@alex", username: "alex" },
      },
      { type: "text", text: " want to join?" },
    ]);
  });

  test("reply enforces parent scoping in the same challenge", async () => {
    query.mockResolvedValueOnce({
      post: makePost({ challengeId: "other" }),
      user: author,
      upvoteCount: 0,
      upvotedByUser: false,
      isAdmin: false,
      isAuthor: false,
      replies: [],
    });
    expect(
      (
        await send("reply", {
          parentPostId: "post_other",
          text: "Hello",
        })
      ).status,
    ).toBe(404);
    expect(mutation).not.toHaveBeenCalled();
  });

  test("update and delete enforce target ownership or admin role", async () => {
    // Non-author, non-admin -> 403
    query.mockResolvedValueOnce({
      post: makePost({ userId: "other_user" }),
      user: { id: "other_user", username: "other", name: "Other", avatarUrl: null },
      upvoteCount: 0,
      upvotedByUser: false,
      isAdmin: false,
      isAuthor: false,
      replies: [],
    });
    expect(
      (
        await send("update", {
          postId: "post_1",
          title: "Hacked",
          text: "Nope",
        })
      ).status,
    ).toBe(403);
    expect(mutation).not.toHaveBeenCalled();

    // Admin can delete another user's post
    query
      .mockReset()
      .mockResolvedValueOnce({
        account: "viewer",
        challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
        history: [],
      })
      .mockResolvedValueOnce({
        post: makePost({ userId: "other_user" }),
        user: { id: "other_user", username: "other", name: "Other", avatarUrl: null },
        upvoteCount: 0,
        upvotedByUser: false,
        isAdmin: true,
        isAuthor: false,
        replies: [],
      });
    mutation.mockResolvedValueOnce("post_1");

    const delRes = await send("delete", { postId: "post_1" });
    expect(delRes.status).toBe(200);
    expect(mutation.mock.calls[0][1]).toEqual({ postId: "post_1" });
  });

  test("pin enforces admin role and top-level post only", async () => {
    // Non-admin -> 403
    query.mockResolvedValueOnce({
      post: makePost(),
      user: author,
      upvoteCount: 0,
      upvotedByUser: false,
      isAdmin: false,
      isAuthor: true,
      replies: [],
    });
    expect((await send("pin", { postId: "post_1" })).status).toBe(403);

    // Reply -> 404
    query
      .mockReset()
      .mockResolvedValueOnce({
        account: "viewer",
        challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
        history: [],
      })
      .mockResolvedValueOnce({
        post: makePost({ _id: "reply_1", parentPostId: "post_1" }),
        user: author,
        upvoteCount: 0,
        upvotedByUser: false,
        isAdmin: true,
        isAuthor: true,
        replies: [],
      });
    expect((await send("pin", { postId: "reply_1" })).status).toBe(404);

    // Admin on top-level -> 200
    query
      .mockReset()
      .mockResolvedValueOnce({
        account: "viewer",
        challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
        history: [],
      })
      .mockResolvedValueOnce({
        post: makePost(),
        user: author,
        upvoteCount: 0,
        upvotedByUser: false,
        isAdmin: true,
        isAuthor: true,
        replies: [],
      });
    mutation.mockResolvedValueOnce({ isPinned: true });

    const pinRes = await send("pin", { postId: "post_1" });
    expect(pinRes.status).toBe(200);
    expect(await pinRes.json()).toEqual({ isPinned: true });
  });

  test("upvote enforces challenge scoping and toggles vote", async () => {
    query.mockResolvedValueOnce({
      post: makePost({ challengeId: "other" }),
      user: author,
      upvoteCount: 0,
      upvotedByUser: false,
      isAdmin: false,
      isAuthor: false,
      replies: [],
    });
    expect((await send("upvote", { postId: "post_other" })).status).toBe(404);

    query
      .mockReset()
      .mockResolvedValueOnce({
        account: "viewer",
        challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
        history: [],
      })
      .mockResolvedValueOnce({
        post: makePost(),
        user: author,
        upvoteCount: 1,
        upvotedByUser: false,
        isAdmin: false,
        isAuthor: false,
        replies: [],
      });
    mutation.mockResolvedValueOnce({ upvoted: true });

    const res = await send("upvote", { postId: "post_1" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ upvoted: true });
  });
});
