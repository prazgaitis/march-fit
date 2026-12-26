import { beforeEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/v1/workouts/route";
import {
  fetchAuthAction,
  fetchAuthMutation,
  fetchAuthQuery,
} from "@/lib/server-auth";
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
const action = vi.mocked(fetchAuthAction);

const send = (actionName: string, args: Record<string, unknown> = {}) =>
  POST(
    new Request("https://www.march.fit/api/v1/workouts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://www.march.fit",
      },
      body: JSON.stringify({
        action: actionName,
        today: "2027-03-12",
        challengeId: "live",
        ...args,
      }),
    }),
  );

const sampleDetailRow = (overrides: Record<string, unknown> = {}) => ({
  activity: {
    _id: "act-1",
    loggedDate: Date.UTC(2027, 2, 11),
    notes: "Great run",
    source: "manual",
    pointsEarned: 25,
    triggeredBonuses: [{ description: "Media bonus", bonusPoints: 1 }],
    metrics: { miles: 5 },
    mediaIds: ["storage-1"],
    optimizedMediaIds: ["cfi:img-1", "cfs:vid-1"],
    cloudinaryPublicIds: [],
    imageUrl: undefined,
  },
  user: { id: "viewer", username: "paul", name: "Paul", avatarUrl: null },
  activityType: {
    id: "run",
    name: "Run",
    scoringConfig: { unit: "miles" },
    isNegative: false,
  },
  challenge: { id: "live", name: "March 2027" },
  likes: 3,
  comments: 1,
  reposts: 2,
  likedByUser: false,
  repostedByUser: false,
  likes: 3,
  comments: 1,
  likedByUser: true,
  mediaUrls: ["https://storage.example/photo.jpg"],
  taggedUsers: [{ id: "friend", username: "alex", name: "Alex" }],
  isOwner: true,
  ...overrides,
});

beforeEach(() => {
  query.mockReset().mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [{ id: "past", start: "2026-03-01", end: "2026-03-31" }],
  });
  mutation.mockReset().mockResolvedValue({ ok: true });
  action.mockReset().mockResolvedValue({
    uploadUrl: "https://upload.cloudflare.example/direct",
    id: "cfs:vid-new",
  });
});

test("requires authentication", async () => {
  vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
  expect((await send("detail", { activityId: "act-1" })).status).toBe(401);
  expect(query).not.toHaveBeenCalled();
});

test("rejects non-member challenge", async () => {
  expect(
    (
      await send("detail", {
        challengeId: "stranger-challenge",
        activityId: "act-1",
      })
    ).status,
  ).toBe(403);
  expect(mutation).not.toHaveBeenCalled();
});

test("blocks activities belonging to a different challenge", async () => {
  query.mockResolvedValueOnce(sampleDetailRow({ challenge: { id: "other" } }));
  expect((await send("detail", { activityId: "act-1" })).status).toBe(404);
});

test("returns detail with mixed image/video media, repost state, tags, and editable metadata", async () => {
  query.mockResolvedValueOnce(sampleDetailRow());
  const res = await send("detail", { activityId: "act-1" });
  expect(res.status).toBe(200);
  const json = await res.json();

  expect(json).toMatchObject({
    sport: "Run",
    activityTypeId: "run",
    unit: "miles",
    day: "2027-03-11",
    challengeStart: "2027-03-01",
    challengeEnd: "2027-03-31",
    archived: false,
    owner: true,
    reposts: 2,
    repostedByUser: false,
    likes: 3,
    comments: 1,
    likedByUser: true,
    taggedUsers: [{ id: "friend", username: "alex", name: "Alex" }],
  });
  expect(json.media).toHaveLength(3);
  expect(json.media[0]).toMatchObject({
    source: "storage",
    ref: "storage-1",
    kind: "image",
  });
  expect(json.media[1]).toMatchObject({
    source: "optimized",
    ref: "cfi:img-1",
    kind: "image",
  });
  expect(json.media[2]).toMatchObject({
    source: "optimized",
    ref: "cfs:vid-1",
    kind: "video",
  });
  expect(json.media[2].url).toContain("/manifest/video.m3u8");
  expect(json.media[2].posterUrl).toContain("/thumbnails/thumbnail.jpg");
});

test("returns the title, numbers and points, and a route only when there is one", async () => {
  query.mockResolvedValueOnce(sampleDetailRow({ route: "_p~iF~ps|U_ulLnnqC" }));
  expect(await (await send("detail", { activityId: "act-1" })).json()).toMatchObject({
    title: "Run",
    notesAreTitle: false,
    stats: [{ label: "Distance", value: "5 mi" }],
    breakdown: [
      { label: "Workout", points: 24 },
      { label: "Media bonus", points: 1 },
    ],
    route: [[38.5, -120.2], [40.7, -120.95]],
  });
});

test("sends no route when the backend withholds it", async () => {
  query.mockResolvedValueOnce(sampleDetailRow({ isOwner: false, route: null }));
  expect((await (await send("detail", { activityId: "act-1" })).json()).route).toBeNull();
});

test("mints Cloudflare direct upload URLs for both images and videos", async () => {
  const res = await send("upload", { kind: "video" });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    uploadUrl: "https://upload.cloudflare.example/direct",
    id: "cfs:vid-new",
  });
  expect(action.mock.calls[0][1]).toEqual({ kind: "video" });
});

test("logs multi-photo and video workout with local date and verified members", async () => {
  query
    .mockResolvedValueOnce([
      { _id: "run", name: "Run", isNegative: false, scoringConfig: { unit: "miles" } },
    ])
    .mockResolvedValueOnce({ id: "friend", username: "alex" });

  const res = await send("log", {
    day: "2027-03-11",
    typeId: "run",
    value: 6.2,
    notes: "Intervals",
    mediaIds: ["cfi:photo-1", "cfs:clip-1"],
    tags: ["friend"],
  });
  expect(res.status).toBe(200);
  expect(mutation.mock.calls[0][1]).toMatchObject({
    challengeId: "live",
    source: "manual",
    activityTypeId: "run",
    loggedDate: "2027-03-11",
    metrics: { miles: 6.2 },
    notes: "Intervals",
    taggedUserIds: ["friend"],
    optimizedMediaIds: ["cfi:photo-1", "cfs:clip-1"],
  });
});

test("blocks logging in archives and future local dates", async () => {
  expect(
    (
      await send("log", {
        challengeId: "past",
        day: "2026-03-10",
        typeId: "run",
        tags: [],
      })
    ).status,
  ).toBe(403);

  query.mockReset().mockResolvedValueOnce({
    account: "viewer",
    challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
    history: [],
  });
  expect(
    (
      await send("log", {
        day: "2027-03-13",
        typeId: "run",
        tags: [],
      })
    ).status,
  ).toBe(403);
  expect(mutation).not.toHaveBeenCalled();
});

test("enforces ownership on delete and soft-deletes own workout", async () => {
  query.mockResolvedValueOnce(sampleDetailRow({ isOwner: false }));
  expect((await send("delete", { activityId: "act-1" })).status).toBe(403);
  expect(mutation).not.toHaveBeenCalled();

  query
    .mockReset()
    .mockResolvedValueOnce({
      account: "viewer",
      challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
      history: [],
    })
    .mockResolvedValueOnce(sampleDetailRow({ isOwner: true }));
  mutation.mockResolvedValueOnce({ deleted: true });

  const res = await send("delete", { activityId: "act-1" });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ deleted: true });
  expect(mutation.mock.calls[0][1]).toEqual({ activityId: "act-1" });
});

test("toggles repost and returns updated count", async () => {
  query.mockResolvedValueOnce(
    sampleDetailRow({ reposts: 2, repostedByUser: false }),
  );
  mutation.mockResolvedValueOnce({ reposted: true });

  const res = await send("repost", { activityId: "act-1" });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ reposted: true, reposts: 3 });
  expect(mutation.mock.calls[0][1]).toEqual({ activityId: "act-1" });
});

test("enforces ownership on edit and rejects spoofed keptMedia refs", async () => {
  query.mockResolvedValueOnce(sampleDetailRow({ isOwner: false }));
  expect(
    (await send("edit", { activityId: "act-1", notes: "hack" })).status,
  ).toBe(403);
  expect(mutation).not.toHaveBeenCalled();

  query
    .mockReset()
    .mockResolvedValueOnce({
      account: "viewer",
      challenge: { id: "live", start: "2027-03-01", end: "2027-03-31" },
      history: [],
    })
    .mockResolvedValueOnce(sampleDetailRow({ isOwner: true }));

  const spoofRes = await send("edit", {
    activityId: "act-1",
    keptMedia: [{ source: "optimized", ref: "cfi:someone-elses-photo" }],
  });
  expect(spoofRes.status).toBe(403);
  expect(mutation).not.toHaveBeenCalled();
});

test("edits own workout fields, media additions/removals, and tags", async () => {
  query
    .mockResolvedValueOnce(sampleDetailRow({ isOwner: true }))
    .mockResolvedValueOnce([
      {
        _id: "bike",
        name: "Cycling",
        isNegative: false,
        scoringConfig: { unit: "km" },
      },
    ])
    .mockResolvedValueOnce({ id: "friend", username: "alex" });
  mutation.mockResolvedValueOnce({ success: true, pointsEarned: 32.5 });

  const res = await send("edit", {
    activityId: "act-1",
    day: "2027-03-10",
    typeId: "bike",
    value: 20,
    notes: "Updated ride",
    tags: ["friend"],
    keptMedia: [{ source: "optimized", ref: "cfi:img-1" }],
    addedMediaIds: ["cfs:new-clip"],
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, pointsEarned: 32.5 });
  expect(mutation.mock.calls[0][1]).toEqual({
    activityId: "act-1",
    notes: "Updated ride",
    loggedDate: "2027-03-10",
    activityTypeId: "bike",
    metrics: { km: 20 },
    taggedUserIds: ["friend"],
    mediaIds: [],
    optimizedMediaIds: ["cfi:img-1", "cfs:new-clip"],
  });
});

test("prevents owner from flagging own workout", async () => {
  query.mockResolvedValueOnce(sampleDetailRow({ isOwner: true }));
  expect(
    (await send("flag", { activityId: "act-1", text: "Looks off" })).status,
  ).toBe(403);
  expect(mutation).not.toHaveBeenCalled();
});
