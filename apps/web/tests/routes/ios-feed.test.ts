import { beforeEach, expect, test, vi } from "vitest";
import { getCurrentUser } from "@/lib/auth";
import { GET } from "@/app/api/ios/route";
import { fetchAuthQuery } from "@/lib/server-auth";

vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn(async () => ({})) }));
vi.mock("@/lib/server-auth", () => ({ fetchAuthQuery: vi.fn() }));

const query = vi.mocked(fetchAuthQuery);
beforeEach(() => {
  query.mockReset().mockResolvedValueOnce({ challenge: { id: "active" } });
});

test("For You returns ranked activity summaries with web metrics", async () => {
  query.mockResolvedValueOnce({
    page: [
      {
        user: {
          name: "Test Runner",
          username: "runner",
          avatarUrl: "https://example.org/avatar",
        },
        activity: {
          _id: "run",
          metrics: { miles: 3.25 },
          loggedDate: Date.UTC(2027, 2, 7),
          pointsEarned: 10,
          createdAt: 1234,
        },
        activityType: { name: "Run", scoringConfig: { unit: "miles" } },
        mediaUrls: [],
        likes: 3,
        comments: 1,
        likedByUser: true,
      },
    ],
  });
  const response = await GET(
    new Request("https://march.fit/api/ios?today=2027-03-08&filter=for_you"),
  );
  expect(query.mock.calls[1]?.[1]).toEqual({
    challengeId: "active",
    resultLimit: 30,
  });
  expect(await response.json()).toMatchObject({
    cursor: null,
    posts: [
      {
        author: "Test Runner",
        username: "runner",
        day: "2027-03-07",
        metric: "3.3 mi",
        likes: 3,
        comments: 1,
        likedByUser: true,
      },
    ],
  });
});

test.each(["following", "all"])(
  "%s preserves the pagination cursor",
  async (filter) => {
    query.mockResolvedValueOnce({
      page: [],
      isDone: false,
      continueCursor: "next",
    });
    const response = await GET(
      new Request(
        `https://march.fit/api/ios?today=2027-03-08&filter=${filter}&cursor=prev`,
      ),
    );
    expect(query.mock.calls[1]?.[1]).toMatchObject({
      followingOnly: filter === "following",
      paginationOpts: { cursor: "prev" },
    });
    expect(await response.json()).toMatchObject({ cursor: "next" });
  },
);

const entry = {
  user: {
    id: "runner",
    username: "fast",
    name: "Test Runner",
    email: "private@example.org",
  },
  rank: 2,
  totalPoints: 40.5,
  currentStreak: 3,
};

test("leaderboard returns only public participant fields", async () => {
  query.mockResolvedValueOnce([entry]);
  const response = await GET(
    new Request("https://march.fit/api/ios?leaderboard=1"),
  );
  expect((await response.json()).standings).toEqual([
    {
      id: "runner",
      username: "fast",
      name: "Test Runner",
      rank: 2,
      points: 40.5,
      streak: 3,
    },
  ]);
});

test("mobile posts render editor notes with separate profile targets", async () => {
  const rich = JSON.stringify({
    type: "doc",
    content: [
      { type: "paragraph", content: [
        { type: "text", text: "Barrys with " },
        { type: "mention", attrs: { id: "private-id", label: "@runner" } },
        { type: "text", text: "!" },
      ] },
      { type: "paragraph", content: [{ type: "text", text: "Great class" }] },
    ],
  });
  query.mockResolvedValueOnce({
    page: [rich, "Night Walk", '{"laps":3}'].map((notes, i) => ({
      activity: { _id: String(i), loggedDate: Date.UTC(2026, 2, 25), metrics: {}, notes },
      mediaUrls: [],
    })),
  });
  const response = await GET(new Request("https://march.fit/api/ios?filter=all"));
  expect(await response.json()).toMatchObject({
    posts: [
      { notes: "Barrys with @runner!\nGreat class", noteParts: [
        { text: "Barrys with " },
        { text: "@runner", userId: "private-id" },
        { text: "!" }, { text: "\n" }, { text: "Great class" },
      ] },
      { notes: "Night Walk" },
      { notes: '{"laps":3}' },
    ],
  });
});

test("mobile posts send every photo, with the first repeated for older apps", async () => {
  const photos = ["https://example.org/1.jpg", "https://example.org/2.jpg"];
  query.mockResolvedValueOnce({
    page: [photos, []].map((mediaUrls, i) => ({
      activity: { _id: String(i), loggedDate: Date.UTC(2026, 2, 25), metrics: {} },
      mediaUrls,
    })),
  });
  const response = await GET(new Request("https://march.fit/api/ios?filter=all"));
  const { posts } = await response.json();
  expect(posts[0]).toMatchObject({
    photo: photos[0],
    media: photos.map((url) => ({ url })),
  });
  expect(posts[1].media).toEqual([]);
  expect(posts[1].photo).toBeUndefined();
});

test("profile scopes history and achievements to a current participant", async () => {
  query
    .mockResolvedValueOnce({ id: "runner", rank: 2 })
    .mockResolvedValueOnce([{ name: "First run", bonusPoints: 5 }])
    .mockResolvedValueOnce({ page: [], isDone: true });
  const response = await GET(
    new Request("https://march.fit/api/ios?profile=runner&filter=for_you"),
  );
  expect(await response.json()).toMatchObject({
    participant: { id: "runner" },
    achievements: [{ name: "First run", bonus: 5 }],
  });
  for (const call of query.mock.calls.slice(2)) {
    expect(call[1]).toMatchObject({ challengeId: "active", userId: "runner" });
  }
});

test("profiles outside the active challenge are unavailable", async () => {
  query.mockResolvedValueOnce(null);
  const response = await GET(
    new Request("https://march.fit/api/ios?profile=outsider"),
  );
  expect(response.status).toBe(404);
  expect(query).toHaveBeenCalledTimes(2);
});

test("For You preserves server order and fractional points across refreshes", async () => {
  const page = [2, 1, 3].map((n) => ({
    activity: {
      _id: String(n),
      createdAt: n,
      loggedDate: Date.UTC(2027, 2, n),
      metrics: {},
      pointsEarned: n + 0.25,
    },
    mediaUrls: [],
  }));
  query.mockResolvedValueOnce({ page })
    .mockResolvedValueOnce({ challenge: { id: "active" } })
    .mockResolvedValueOnce({ page: [...page].reverse() });
  for (const order of [[2, 1, 3], [3, 1, 2]]) {
    const response = await GET(new Request("https://march.fit/api/ios?filter=for_you"));
    expect(await response.json()).toMatchObject({
      posts: order.map((n) => ({ id: String(n), points: n + 0.25 })),
    });
  }
});

test("temporary auth errors do not sign the app out", async () => {
  vi.mocked(getCurrentUser).mockRejectedValueOnce(new Error("offline"));
  expect((await GET(new Request("https://march.fit/api/ios"))).status).toBe(503);
});

test("a signed-in member without a challenge gets private account JSON", async () => {
  const context = { account: "member", challenge: null, recentChallenge: null, strava: false };
  query.mockReset().mockResolvedValueOnce(context);
  const response = await GET(new Request("https://march.fit/api/ios?today=2027-03-08"));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual(context);
  expect(query).toHaveBeenCalledTimes(1);
});

test("an unavailable challenge lookup does not sign the member out", async () => {
  query.mockReset().mockRejectedValueOnce(new Error("offline"));
  const response = await GET(new Request("https://march.fit/api/ios?today=2027-03-08"));
  expect(response.status).toBe(503);
});

test("account diagnostics correlate the failing stage without logging credentials", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    query.mockReset().mockRejectedValueOnce(new Error("sensitive payload"));
    await GET(new Request("https://march.fit/api/ios", {
      headers: { "x-march-request": "ABCDEF12", "x-march-build": "7", cookie: "session=private" },
    }));
    expect(log).toHaveBeenCalledWith("[ios] account request failed", {
      reference: "ABCDEF12", stage: "challenge", requestId: null, build: 7, errorType: "Error",
    });
  } finally {
    log.mockRestore();
  }
});

test("archive standings use only a past membership", async () => {
  const past = { id: "past", name: "March", start: "2026-03-01", end: "2026-03-31" };
  const current = { challenge: { id: "active" }, history: [past] };
  query.mockReset().mockResolvedValueOnce(current).mockResolvedValueOnce([]);
  const response = await GET(new Request("https://march.fit/api/ios?archive=past&leaderboard=1"));
  expect(query.mock.calls[1]?.[1]).toEqual({ challengeId: "past" });
  expect(await response.json()).toMatchObject({ challenge: past, standings: [] });
  expect(current.challenge.id).toBe("active");
  query.mockReset().mockResolvedValueOnce(current);
  expect((await GET(new Request("https://march.fit/api/ios?archive=other&leaderboard=1"))).status).toBe(404);
  expect(query).toHaveBeenCalledTimes(1);
});

test("v1 home opens the last season without changing the sync context", async () => {
  const { GET: home } = await import("@/app/api/v1/home/route");
  const past = { id: "last" };
  const account = { challenge: null, upcoming: [], history: [past] };
  query.mockReset().mockResolvedValueOnce(account).mockResolvedValueOnce({ page: [] }).mockResolvedValueOnce(account);
  const url = "https://march.fit/api/v1/home?home=1&filter=for_you";
  expect(await (await home(new Request(url))).json()).toMatchObject({ challenge: past, posts: [] });
  expect(await (await home(new Request(url + "&context=1"))).json()).toEqual(account);
});

test("newer apps open on the next challenge, older ones on the last season", async () => {
  const account = { challenge: null, upcoming: [{ id: "next" }], history: [{ id: "last" }] };
  query.mockReset().mockResolvedValueOnce(account);
  const url = "https://march.fit/api/v1/home?home=1&filter=for_you";
  expect(await (await GET(new Request(url + "&upcoming=1"))).json()).toEqual(account);
  query.mockResolvedValueOnce(account).mockResolvedValueOnce({ page: [] });
  expect(await (await GET(new Request(url))).json()).toMatchObject({ challenge: { id: "last" } });
});

test("v1 stories group recent workout photos and exclude expired media", async () => {
  const { GET: home } = await import("@/app/api/v1/home/route");
  const item = (createdAt: number) => ({
    activity: { _id: "run", createdAt, pointsEarned: 5 },
    user: { id: "runner", username: "runner" },
    activityType: { name: "Run" }, mediaUrls: ["https://example.org/photo.jpg"],
  });
  query.mockResolvedValueOnce({ page: [item(Date.now()), item(Date.now() - 49 * 3600000)] });
  const result = await home(new Request("https://march.fit/api/v1/home?stories=1"));
  expect(await result.json()).toMatchObject({ stories: [{ user: { id: "runner" }, slides: [{ activityId: "run" }] }] });
});

test.each([
  ["an old build", { "X-March-Build": "6" }, "home=1", 426],
  ["a supported build", { "X-March-Build": "7" }, "home=1", 200],
  ["an app that sends no build", {}, "home=1", 200],
  ["background Health sync on an old build", { "X-March-Build": "6" }, "context=1", 200],
])("%s is handled", async (_name, headers, params, status) => {
  query.mockReset().mockResolvedValueOnce({ challenge: null, upcoming: [], history: [] });
  const response = await GET(
    new Request(`https://march.fit/api/v1/home?today=2027-03-08&${params}`, {
      headers: headers as Record<string, string>,
    }),
  );
  expect(response.status).toBe(status);
  if (status === 426)
    expect(await response.json()).toMatchObject({ code: "UPDATE_REQUIRED" });
});
