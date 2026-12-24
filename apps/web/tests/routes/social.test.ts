import { beforeEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/v1/social/route";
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
const send = (action: string, args: Record<string, unknown> = {}) =>
  POST(
    new Request("https://www.march.fit/api/v1/social", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://www.march.fit",
      },
      body: JSON.stringify({
        action,
        today: "2027-03-12",
        challengeId: "live",
        ...args,
      }),
    }),
  );
beforeEach(() => {
  query.mockReset().mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [{ id: "past" }],
  });
  mutation.mockReset().mockResolvedValue({ liked: true });
});
test("requires authentication", async () => {
  vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
  expect((await send("following")).status).toBe(401);
  expect(query).not.toHaveBeenCalled();
});
test("blocks activities in a different challenge", async () => {
  query.mockResolvedValueOnce({ challenge: { id: "other" } });
  expect((await send("like", { activityId: "workout" })).status).toBe(404);
  expect(mutation).not.toHaveBeenCalled();
});
test("likes a visible activity using the authenticated session", async () => {
  query.mockResolvedValueOnce({ challenge: { id: "live" } });
  expect(
    await (
      await send("like", { activityId: "workout", userId: "other" })
    ).json(),
  ).toEqual({ liked: true });
  expect(mutation.mock.calls[0][1]).toEqual({ activityId: "workout" });
});
test("does not trust a client supplied actor for notifications", async () => {
  await send("read", { userId: "other" });
  expect(mutation.mock.calls[0][1]).toEqual({ userId: "viewer" });
});
test("requires a fellow member for pokes", async () => {
  query.mockResolvedValueOnce(null);
  expect((await send("poke", { userId: "outsider" })).status).toBe(403);
  expect(mutation).not.toHaveBeenCalled();
});
test("encodes a reply as a web mention with a verified username", async () => {
  query
    .mockResolvedValueOnce({ challenge: { id: "live" } })
    .mockResolvedValueOnce({ id: "runner", username: "alex" });
  await send("comment", {
    activityId: "workout",
    mention: "runner",
    text: "Nice!",
  });
  expect(
    JSON.parse(String(mutation.mock.calls[0][1].content)).content[0].content[0]
      .attrs,
  ).toEqual({ id: "runner", label: "@alex" });
});
test("blocks logging in archives", async () => {
  expect(
    (
      await send("log", {
        challengeId: "past",
        day: "2027-03-11",
        typeId: "run",
        tags: [],
      })
    ).status,
  ).toBe(403);
  expect(mutation).not.toHaveBeenCalled();
});
test("logs the local day and configured metric without accepting client points", async () => {
  query.mockResolvedValueOnce([
    { _id: "run", name: "Run", scoringConfig: { unit: "miles" } },
  ]);
  await send("log", {
    day: "2027-03-11",
    typeId: "run",
    value: 5,
    tags: [],
    points: 100,
  });
  expect(mutation.mock.calls[0][1]).toMatchObject({
    source: "manual",
    loggedDate: "2027-03-11",
    metrics: { miles: 5 },
  });
  expect(mutation.mock.calls[0][1]).not.toHaveProperty("points");
});

test("forum reply notifications open the parent thread", async () => {
  query.mockResolvedValueOnce([
    {
      id: "notice",
      type: "forum_reply",
      actor: { id: "runner", username: "alex" },
      createdAt: 1,
      data: { challengeId: "live", postId: "reply", parentPostId: "thread" },
    },
  ]);
  const response = await send("notifications");
  expect(await response.json()).toMatchObject({
    items: [{ threadId: "thread", challengeId: "live" }],
  });
});
test("sends feedback with the app build for the signed-in member", async () => {
  await send("sendFeedback", { type: "idea", text: " More themes ", userId: "other" });
  expect(mutation.mock.calls[0][1]).toEqual({
    challengeId: "live",
    type: "idea",
    description: "More themes",
  });
  query.mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [],
  });
  await POST(
    new Request("https://www.march.fit/api/v1/social", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-March-Build": "8" },
      body: JSON.stringify({
        action: "sendFeedback",
        today: "2027-03-12",
        challengeId: "live",
        type: "bug",
        text: "It froze",
      }),
    }),
  );
  expect(mutation.mock.calls[1][1]).toMatchObject({
    description: "It froze\n\niPhone app, build 8",
  });
});
test("rejects empty feedback", async () => {
  expect((await send("sendFeedback", { type: "bug", text: "  " })).status).toBe(400);
  expect(mutation).not.toHaveBeenCalled();
});
test("lists feedback and its replies without private fields", async () => {
  query.mockResolvedValueOnce({
    items: [{ id: "f", type: "bug", description: "It froze", status: "fixed", createdAt: 5, reporter: { id: "viewer" } }],
    canMarkFixed: false,
  });
  expect(await (await send("feedback")).json()).toEqual({
    items: [{ id: "f", type: "bug", text: "It froze", fixed: true, createdAt: 5 }],
  });
  query.mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [],
  }).mockResolvedValueOnce([
    { comment: { id: "c", content: "Fixed", createdAt: "2027-03-02T00:00:00.000Z" }, author: { id: "admin", username: "sam" } },
  ]);
  expect(await (await send("feedbackReplies", { feedbackId: "f" })).json()).toEqual({
    items: [{ id: "c", text: "Fixed", author: { id: "admin", username: "sam" }, createdAt: Date.UTC(2027, 2, 2) }],
  });
});
test("an admin opens one feedback item from a notification", async () => {
  query.mockResolvedValueOnce({
    items: [
      { id: "f", type: "bug", description: "It froze", status: "open", createdAt: 5, reporter: { id: "r", username: "alex" } },
    ],
  });
  expect(await (await send("adminFeedback", { feedbackId: "f" })).json()).toMatchObject({
    id: "f",
    text: "It froze",
    from: { username: "alex" },
  });
});
test("members can't open other people's feedback", async () => {
  query.mockRejectedValueOnce(new Error("Not authorized"));
  expect((await send("adminFeedback", { feedbackId: "f" })).status).toBe(422);
});

test("reports a comment to the challenge admins", async () => {
  mutation.mockResolvedValueOnce({ reported: true });
  const response = await send("report", {
    target: "comment",
    targetId: "c1",
    text: " Rude ",
    userId: "other",
  });
  expect(await response.json()).toEqual({ reported: true });
  expect(mutation.mock.calls[0][1]).toEqual({
    challengeId: "live",
    target: "comment",
    targetId: "c1",
    reason: "Rude",
  });
});
test.each([false, true])("offers deleting others' comments to admins only (%s)", async (isAdmin) => {
  const row = (id: string, isAuthor: boolean) => ({
    comment: { id, content: "Hi" },
    author: { id: "p", username: "p" },
    likeCount: 0,
    likedByMe: false,
    isAuthor,
  });
  query
    .mockResolvedValueOnce({ challenge: { id: "live" } })
    .mockResolvedValueOnce({
      isDone: true,
      continueCursor: "",
      page: [row("mine", true), row("theirs", false)],
    })
    .mockResolvedValueOnce({ isAdmin, reason: null });
  const { items } = await (await send("comments", { activityId: "workout" })).json();
  expect(items.map((i: { canDelete: boolean }) => i.canDelete)).toEqual([true, isAdmin]);
});
