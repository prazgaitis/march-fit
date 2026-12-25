import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  fetchAuthAction,
  fetchAuthMutation,
  fetchAuthQuery,
} from "@/lib/server-auth";
import { getCurrentUser } from "@/lib/auth";
import {
  createStravaOAuthState,
  verifyStravaOAuthState,
} from "@/app/api/v1/account/strava/state";
import { GET as stravaCallbackGET } from "@/app/api/v1/account/strava/callback/route";

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(),
}));
vi.mock("@/lib/server-auth", () => ({
  fetchAuthMutation: vi.fn(),
  fetchAuthQuery: vi.fn(),
  fetchAuthAction: vi.fn(),
}));

const mockedGetCurrentUser = vi.mocked(getCurrentUser);
const mockedQuery = vi.mocked(fetchAuthQuery);
const mockedMutation = vi.mocked(fetchAuthMutation);
const mockedAction = vi.mocked(fetchAuthAction);

const VIEWER = {
  _id: "user_viewer",
  username: "alex",
  email: "alex@example.com",
  name: "Alex Runner",
  location: "Chicago, IL",
  avatarUrl: "https://imagedelivery.net/hash/old/thumbnail",
  role: "user" as const,
  createdAt: 1,
  updatedAt: 1,
};

async function postAccount(
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  const { POST } = await import("@/app/api/v1/account/route");
  return POST(
    new Request("https://www.march.fit/api/v1/account", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://www.march.fit",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

describe("api/v1/account", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.resetModules();
    process.env.NEXT_PUBLIC_STRAVA_CLIENT_ID = "strava_client_123";
    process.env.STRAVA_CLIENT_SECRET = "strava_secret_super_private";
    process.env.NEXT_PUBLIC_CLOUDFLARE_IMAGES_ACCOUNT_HASH = "cf_hash_abc";

    mockedGetCurrentUser.mockReset().mockResolvedValue(VIEWER as never);
    mockedQuery.mockReset();
    mockedMutation.mockReset();
    mockedAction.mockReset();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  });

  test("rejects unauthenticated requests with 401", async () => {
    mockedGetCurrentUser.mockResolvedValueOnce(null);
    const res = await postAccount({ action: "profile", today: "2027-03-12" });
    expect(res.status).toBe(401);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  test("names a new account as it is made", async () => {
    mockedMutation.mockResolvedValueOnce({ _id: "user_new" });
    const res = await postAccount({ action: "start", name: " Mia Lopez " });
    expect(res.status).toBe(200);
    expect(mockedMutation).toHaveBeenCalledWith(expect.anything(), { name: "Mia Lopez" });
    // Looking the account up first would create it without the name.
    expect(mockedGetCurrentUser).not.toHaveBeenCalled();

    mockedMutation.mockResolvedValueOnce(null);
    expect((await postAccount({ action: "start", name: "Mia" })).status).toBe(401);
    expect((await postAccount({ action: "start", name: " " })).status).toBe(400);
  });

  test("rejects cross-origin requests with 403", async () => {
    const res = await postAccount(
      { action: "profile", today: "2027-03-12" },
      { Origin: "https://evil.example" },
    );
    expect(res.status).toBe(403);
  });

  test("returns profile, strava status, and active challenge", async () => {
    mockedQuery
      .mockResolvedValueOnce({
        account: VIEWER._id,
        challenge: { id: "ch_live", name: "March Fit 2027", start: "2027-03-01", end: "2027-03-31" },
        upcoming: [],
        history: [],
      })
      .mockResolvedValueOnce([
        { _id: "int_1", service: "strava", revoked: false, athleteId: 998877 },
      ])
      .mockResolvedValueOnce({ ageDecade: 30, maxHeartRate: 185 })
      .mockResolvedValueOnce({
        _id: "ch_live",
        name: "March Fit 2027",
        allowGenderEdit: true,
      });

    const res = await postAccount({ action: "profile", today: "2027-03-12" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      user: {
        id: "user_viewer",
        username: "alex",
        email: "alex@example.com",
        name: "Alex Runner",
        location: "Chicago, IL",
        avatarUrl: "https://imagedelivery.net/hash/old/thumbnail",
        gender: null,
      },
      heartRate: { ageDecade: 30, maxHeartRate: 185 },
      allowGenderEdit: true,
      strava: {
        connected: true,
        athleteId: 998877,
        configured: true,
      },
      avatarUploadEnabled: true,
      activeChallenge: { id: "ch_live", name: "March Fit 2027" },
    });
  });

  test("updates profile using authenticated userId and server-resolved Cloudflare avatar URL", async () => {
    mockedMutation.mockResolvedValueOnce(VIEWER._id);
    mockedQuery.mockResolvedValueOnce({
      ...VIEWER,
      name: "Alex Updated",
      location: "Austin, TX",
      avatarUrl: "https://imagedelivery.net/cf_hash_abc/img-42/thumbnail",
    });

    const res = await postAccount({
      action: "updateProfile",
      today: "2027-03-12",
      userId: "other_user",
      email: "hijack@example.com",
      avatarUrl: "https://evil.example/avatar.png",
      name: "Alex Updated",
      location: "Austin, TX",
      avatarPhoto: "cfi:img-42",
    });

    expect(res.status).toBe(200);
    expect(mockedMutation).toHaveBeenCalledTimes(1);
    expect(mockedMutation.mock.calls[0][1]).toEqual({
      userId: "user_viewer",
      name: "Alex Updated",
      location: "Austin, TX",
      avatarUrl: "https://imagedelivery.net/cf_hash_abc/img-42/thumbnail",
    });
  });

  test("clears avatar when removeAvatar is true", async () => {
    mockedMutation.mockResolvedValueOnce(VIEWER._id);
    mockedQuery.mockResolvedValueOnce({ ...VIEWER, avatarUrl: "" });

    const res = await postAccount({
      action: "updateProfile",
      today: "2027-03-12",
      removeAvatar: true,
    });

    expect(res.status).toBe(200);
    expect(mockedMutation.mock.calls[0][1]).toEqual({
      userId: "user_viewer",
      avatarUrl: "",
    });
    expect((await res.json()).user.avatarUrl).toBeNull();
  });

  test("blocks gender update when active challenge does not allow gender edits", async () => {
    mockedQuery
      .mockResolvedValueOnce({
        account: VIEWER._id,
        challenge: { id: "ch_live", name: "March Fit" },
        upcoming: [],
        history: [],
      })
      .mockResolvedValueOnce({
        _id: "ch_live",
        name: "March Fit",
        allowGenderEdit: false,
      });

    const res = await postAccount({
      action: "updateProfile",
      today: "2027-03-12",
      gender: "female",
    });

    expect(res.status).toBe(403);
    expect(mockedMutation).not.toHaveBeenCalled();
  });

  test("uploadAvatar requests Cloudflare direct upload URL", async () => {
    mockedAction.mockResolvedValueOnce({
      uploadUrl: "https://upload.imagedelivery.net/direct",
      id: "cfi:new-avatar",
    });

    const res = await postAccount({ action: "uploadAvatar" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      uploadUrl: "https://upload.imagedelivery.net/direct",
      id: "cfi:new-avatar",
    });
  });

  test("blocks invitations for non-active or non-member challenges", async () => {
    mockedQuery.mockResolvedValueOnce({
      account: VIEWER._id,
      challenge: { id: "ch_live", name: "Live" },
      upcoming: [],
      history: [{ id: "ch_past", name: "Past" }],
    });

    const res = await postAccount({
      action: "invites",
      today: "2027-03-12",
      challengeId: "ch_past",
    });
    expect(res.status).toBe(403);
  });

  test("shows who joined, and allows invites, before a challenge starts", async () => {
    const context = {
      account: VIEWER._id,
      challenge: null,
      upcoming: [{ id: "ch_next", name: "March Fitness 2027" }],
      history: [],
    };
    mockedQuery
      .mockResolvedValueOnce(context)
      .mockResolvedValueOnce({ participantCount: 20, announcement: "private" })
      .mockResolvedValueOnce([{ id: "u2", username: "sam", email: "private@example.com" }]);
    const roster = { action: "roster", today: "2027-02-12", challengeId: "ch_next" };
    expect(await (await postAccount(roster)).json()).toEqual({
      count: 20,
      people: [{ id: "u2", name: "sam", avatarUrl: null }],
    });

    mockedQuery.mockResolvedValueOnce(context).mockResolvedValueOnce(null).mockResolvedValueOnce([]);
    expect(await (await postAccount({ ...roster, action: "invites" })).json()).toMatchObject({
      challengeName: "March Fitness 2027",
    });

    mockedQuery.mockResolvedValueOnce(context);
    expect((await postAccount({ ...roster, challengeId: "other" })).status).toBe(403);
  });

  test("loads invites and sends deduplicated invite emails using server origin", async () => {
    mockedQuery
      .mockResolvedValueOnce({
        account: VIEWER._id,
        challenge: { id: "ch_live", name: "March Fit 2027" },
        upcoming: [],
        history: [],
      })
      .mockResolvedValueOnce("AbCd1234")
      .mockResolvedValueOnce([
        {
          id: "u2",
          username: "sam",
          name: "Sam",
          avatarUrl: "https://example.com/sam.jpg",
          joinedAt: 1700000000000,
        },
      ]);

    const loadRes = await postAccount({
      action: "invites",
      today: "2027-03-12",
      challengeId: "ch_live",
    });
    expect(loadRes.status).toBe(200);
    expect(await loadRes.json()).toEqual({
      challengeId: "ch_live",
      challengeName: "March Fit 2027",
      code: "AbCd1234",
      inviteUrl: "https://www.march.fit/challenges/ch_live/invite/AbCd1234",
      invited: [
        {
          id: "u2",
          username: "sam",
          name: "Sam",
          avatarUrl: "https://example.com/sam.jpg",
          joinedAt: 1700000000000,
        },
      ],
    });

    mockedQuery
      .mockResolvedValueOnce({
        account: VIEWER._id,
        challenge: { id: "ch_live", name: "March Fit 2027" },
        upcoming: [],
        history: [],
      })
      .mockResolvedValueOnce("AbCd1234");
    mockedMutation.mockResolvedValueOnce({ sentCount: 2, failedCount: 0 });

    const sendRes = await postAccount({
      action: "sendInvites",
      today: "2027-03-12",
      challengeId: "ch_live",
      origin: "https://phishing.example",
      emails: ["Friend@Example.com", "friend@example.com", "two@example.com"],
    });
    expect(sendRes.status).toBe(200);
    expect(mockedMutation.mock.calls[0][1]).toEqual({
      challengeId: "ch_live",
      emails: ["Friend@Example.com", "two@example.com"],
      origin: "https://www.march.fit",
    });
    expect(await sendRes.json()).toEqual({
      sentCount: 2,
      failedCount: 0,
      code: "AbCd1234",
      inviteUrl: "https://www.march.fit/challenges/ch_live/invite/AbCd1234",
    });
  });

  test("stravaStart returns authorizeUrl with signed state bound to viewer", async () => {
    const res = await postAccount({ action: "stravaStart" });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      authorizeUrl: string;
      state: string;
      callbackScheme: string;
    };
    expect(data.callbackScheme).toBe("marchfit");

    const authUrl = new URL(data.authorizeUrl);
    expect(authUrl.origin + authUrl.pathname).toBe(
      "https://www.strava.com/oauth/authorize",
    );
    expect(authUrl.searchParams.get("client_id")).toBe("strava_client_123");
    expect(authUrl.searchParams.get("redirect_uri")).toBe(
      "https://www.march.fit/api/v1/account/strava/callback",
    );
    expect(authUrl.searchParams.get("state")).toBe(data.state);

    const verified = verifyStravaOAuthState(data.state);
    expect(verified?.userId).toBe(VIEWER._id);
  });

  test("strava callback route validates state and redirects to marchfit scheme", async () => {
    const badRes = await stravaCallbackGET(
      new NextRequest(
        "https://www.march.fit/api/v1/account/strava/callback?code=abc&state=tampered",
      ),
    );
    expect(badRes.status).toBe(400);

    const validState = createStravaOAuthState(VIEWER._id)!;
    const okRes = await stravaCallbackGET(
      new NextRequest(
        `https://www.march.fit/api/v1/account/strava/callback?code=strava_code_9&state=${encodeURIComponent(validState)}`,
      ),
    );
    expect(okRes.status).toBe(302);
    const location = new URL(okRes.headers.get("location")!);
    expect(location.protocol).toBe("marchfit:");
    expect(location.host).toBe("strava");
    expect(location.pathname).toBe("/callback");
    expect(location.searchParams.get("code")).toBe("strava_code_9");
    expect(location.searchParams.get("state")).toBe(validState);

    const deniedRes = await stravaCallbackGET(
      new NextRequest(
        `https://www.march.fit/api/v1/account/strava/callback?error=access_denied&state=${encodeURIComponent(validState)}`,
      ),
    );
    expect(deniedRes.status).toBe(302);
    const deniedLoc = new URL(deniedRes.headers.get("location")!);
    expect(deniedLoc.searchParams.get("error")).toBe("access_denied");
    expect(deniedLoc.searchParams.get("state")).toBe(validState);
  });

  test("stravaComplete rejects tampered, expired, or another user's state", async () => {
    const otherUserState = createStravaOAuthState("user_other")!;
    const crossUserRes = await postAccount({
      action: "stravaComplete",
      code: "code_123",
      state: otherUserState,
    });
    expect(crossUserRes.status).toBe(403);

    const expiredState = createStravaOAuthState(
      VIEWER._id,
      Date.now() - 15 * 60 * 1000,
    )!;
    const expiredRes = await postAccount({
      action: "stravaComplete",
      code: "code_123",
      state: expiredState,
    });
    expect(expiredRes.status).toBe(403);
    expect(mockedMutation).not.toHaveBeenCalled();
  });

  test("stravaComplete exchanges code and persists tokens", async () => {
    const validState = createStravaOAuthState(VIEWER._id)!;
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          access_token: "acc_1",
          refresh_token: "ref_1",
          expires_at: 1899999999,
          athlete: { id: 445566 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as typeof fetch;
    mockedMutation.mockResolvedValueOnce("int_new");

    const res = await postAccount({
      action: "stravaComplete",
      code: "strava_code_ok",
      state: validState,
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ connected: true, athleteId: 445566 });
    expect(mockedMutation.mock.calls[0][1]).toEqual({
      accessToken: "acc_1",
      refreshToken: "ref_1",
      expiresAt: 1899999999,
      athleteId: 445566,
    });
  });

  test("stravaDisconnect unlinks active connection and is idempotent", async () => {
    mockedQuery.mockResolvedValueOnce([
      { _id: "int_1", service: "strava", revoked: false, athleteId: 445566 },
    ]);
    mockedMutation.mockResolvedValueOnce(undefined);

    const res1 = await postAccount({ action: "stravaDisconnect" });
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ connected: false });
    expect(mockedMutation).toHaveBeenCalledTimes(1);

    mockedQuery.mockResolvedValueOnce([]);
    const res2 = await postAccount({ action: "stravaDisconnect" });
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ connected: false });
    expect(mockedMutation).toHaveBeenCalledTimes(1);
  });

  test("deletes the account only with the confirmation", async () => {
    expect((await postAccount({ action: "deleteAccount" })).status).toBe(400);
    expect(mockedMutation).not.toHaveBeenCalled();
    mockedMutation.mockResolvedValueOnce({ deleted: true });
    const response = await postAccount({
      action: "deleteAccount",
      confirm: "delete",
      userId: "someone_else",
    });
    expect(await response.json()).toEqual({ deleted: true });
    expect(mockedMutation.mock.calls[0][1]).toEqual({ confirm: "delete" });
  });

  test("blocks, unblocks and lists people", async () => {
    mockedMutation.mockResolvedValueOnce({ blocked: true });
    expect(await (await postAccount({ action: "block", userId: "sam" })).json()).toEqual({
      blocked: true,
    });
    expect(mockedMutation.mock.calls[0][1]).toEqual({ userId: "sam" });
    mockedQuery.mockResolvedValueOnce([{ id: "sam", username: "sam" }]);
    expect(await (await postAccount({ action: "blocked" })).json()).toEqual({
      people: [{ id: "sam", username: "sam" }],
    });
  });
});
