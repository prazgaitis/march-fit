import { api } from "@repo/backend";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import {
  fetchAuthAction,
  fetchAuthMutation as mutate,
  fetchAuthQuery,
} from "@/lib/server-auth";
import { homeData } from "@/lib/home/convex";
import { mobileJson } from "@/lib/home/http";
import {
  getOptimizedMediaUrl,
  isMediaOptimizerConfigured,
} from "@/lib/media-optimizer";
import {
  STRAVA_IOS_CALLBACK_SCHEME,
  createStravaOAuthState,
  verifyStravaOAuthState,
} from "./strava/state";

type IntegrationDoc = {
  _id: string;
  service: string;
  revoked: boolean;
  athleteId?: number;
};

type ChallengeDoc = {
  _id: string;
  name: string;
  allowGenderEdit?: boolean;
};

type HeartRate = {
  ageDecade: number | null;
  maxHeartRate: number | null;
};

type InvitedUser = {
  id: string;
  username: string;
  name?: string;
  avatarUrl?: string;
  joinedAt: number;
};

type BlockedPerson = {
  id: string;
  username: string;
  name?: string;
  avatarUrl?: string;
};

const id = z.string().min(1).max(128);
const day = z.iso.date();
const cfiId = z.string().regex(/^cfi:[a-zA-Z0-9-]+$/);

const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    name: z.string().trim().min(1).max(100),
  }),
  z.object({
    action: z.literal("profile"),
    today: day,
  }),
  z.object({
    action: z.literal("uploadAvatar"),
  }),
  z.object({
    action: z.literal("updateProfile"),
    today: day,
    name: z.string().trim().min(1).max(100).optional(),
    location: z.string().trim().max(120).optional(),
    avatarPhoto: cfiId.optional(),
    removeAvatar: z.boolean().optional(),
    gender: z.enum(["male", "female"]).optional(),
  }),
  z.object({
    action: z.literal("updateHeartRate"),
    ageDecade: z.number().int().nullable(),
    maxHeartRate: z.number().int().nullable(),
  }),
  z.object({
    action: z.literal("roster"),
    today: day,
    challengeId: id,
  }),
  z.object({
    action: z.literal("invites"),
    today: day,
    challengeId: id,
  }),
  z.object({
    action: z.literal("createInvite"),
    today: day,
    challengeId: id,
  }),
  z.object({
    action: z.literal("sendInvites"),
    today: day,
    challengeId: id,
    emails: z.array(z.string().trim().email().max(254)).min(1).max(10),
  }),
  z.object({
    action: z.literal("stravaStart"),
  }),
  z.object({
    action: z.literal("stravaComplete"),
    code: z.string().regex(/^[a-zA-Z0-9._-]{1,256}$/),
    state: z.string().min(1).max(512),
  }),
  z.object({
    action: z.literal("stravaDisconnect"),
  }),
  z.object({ action: z.literal("blocked") }),
  z.object({ action: z.enum(["block", "unblock"]), userId: id }),
  z.object({ action: z.literal("deleteAccount"), confirm: z.literal("delete") }),
]);

const stravaTokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_at: z.number().finite(),
  athlete: z.object({
    id: z.number().int().positive(),
  }),
});

const ROSTER_SHOWN = 12;

const q = api.queries;
const m = api.mutations;
const reject = (status = 400) => new Response(null, { status });

function formatUser(viewer: {
  _id: string;
  username: string;
  email: string;
  name?: string;
  location?: string;
  avatarUrl?: string;
  gender?: "male" | "female";
}) {
  return {
    id: viewer._id,
    username: viewer.username,
    email: viewer.email,
    name: viewer.name ?? "",
    location: viewer.location ?? "",
    avatarUrl: viewer.avatarUrl && viewer.avatarUrl.length > 0 ? viewer.avatarUrl : null,
    gender: viewer.gender ?? null,
  };
}

function isStravaConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_STRAVA_CLIENT_ID &&
      process.env.STRAVA_CLIENT_SECRET,
  );
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return reject(415);
  }
  const requestOrigin = new URL(request.url).origin;
  const origin = request.headers.get("origin");
  if (origin && origin !== requestOrigin) {
    return reject(403);
  }

  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return reject(400);
  }

  const a = parsed.data;

  try {
    // Names a new account as it is made. An existing account keeps its name.
    if (a.action === "start") {
      const user = await mutate(m.users.ensureCurrent, { name: a.name });
      return user ? mobileJson({ success: true }) : reject(401);
    }

    const viewer = await getCurrentUser(true);
    if (!viewer) {
      return reject(401);
    }

    switch (a.action) {
      case "profile": {
        const [ctx, integrations, heartRate] = await Promise.all([
          homeData.context(a.today),
          fetchAuthQuery<IntegrationDoc[]>(q.integrations.getByUser, {
            userId: viewer._id,
          }),
          fetchAuthQuery<HeartRate | null>(q.users.heartRate, {}),
        ]);
        const challenge = ctx.challenge
          ? await fetchAuthQuery<ChallengeDoc | null>(q.challenges.getById, {
              challengeId: ctx.challenge.id,
            })
          : null;
        const activeStrava = integrations.find(
          (i) => i.service === "strava" && !i.revoked,
        );

        return mobileJson({
          user: formatUser(viewer),
          heartRate: heartRate ?? { ageDecade: null, maxHeartRate: null },
          allowGenderEdit: Boolean(challenge?.allowGenderEdit),
          strava: {
            connected: Boolean(activeStrava),
            athleteId: activeStrava?.athleteId ?? null,
            configured: isStravaConfigured(),
          },
          avatarUploadEnabled: isMediaOptimizerConfigured,
          activeChallenge: ctx.challenge
            ? { id: ctx.challenge.id, name: ctx.challenge.name }
            : null,
        });
      }

      case "uploadAvatar": {
        if (!isMediaOptimizerConfigured) {
          return reject(503);
        }
        return mobileJson(
          await fetchAuthAction(
            api.actions.cloudflareMedia.createDirectUploadUrl,
            { kind: "image" },
          ),
        );
      }

      case "updateProfile": {
        if (a.avatarPhoto && a.removeAvatar) {
          return reject(400);
        }
        const updates: Record<string, unknown> = {
          userId: viewer._id,
        };
        if (a.name !== undefined) {
          updates.name = a.name;
        }
        if (a.location !== undefined) {
          updates.location = a.location;
        }
        if (a.avatarPhoto !== undefined) {
          if (!isMediaOptimizerConfigured) {
            return reject(503);
          }
          updates.avatarUrl = getOptimizedMediaUrl(a.avatarPhoto, "thumbnail");
        } else if (a.removeAvatar) {
          updates.avatarUrl = "";
        }
        if (a.gender !== undefined) {
          const ctx = await homeData.context(a.today);
          const challenge = ctx.challenge
            ? await fetchAuthQuery<ChallengeDoc | null>(q.challenges.getById, {
                challengeId: ctx.challenge.id,
              })
            : null;
          if (!challenge?.allowGenderEdit) {
            return reject(403);
          }
          updates.gender = a.gender;
        }

        await mutate(m.users.updateUser, updates);

        const refreshed = await fetchAuthQuery<typeof viewer | null>(
          q.users.current,
          {},
        );
        const updatedUser = refreshed ?? {
          ...viewer,
          ...(a.name !== undefined ? { name: a.name } : {}),
          ...(a.location !== undefined ? { location: a.location } : {}),
          ...(typeof updates.avatarUrl === "string"
            ? { avatarUrl: updates.avatarUrl }
            : {}),
          ...(a.gender !== undefined ? { gender: a.gender } : {}),
        };

        return mobileJson({ user: formatUser(updatedUser) });
      }

      case "updateHeartRate": {
        const heartRate: HeartRate = {
          ageDecade: a.ageDecade,
          maxHeartRate: a.maxHeartRate,
        };
        await mutate(m.users.updateHeartRate, heartRate);
        return mobileJson({ heartRate });
      }

      // Who has joined a challenge that hasn't started, newest first.
      case "roster": {
        const ctx = await homeData.context(a.today);
        if (!ctx.upcoming.some((c) => c.id === a.challengeId)) {
          return reject(403);
        }
        const [challenge, people] = await Promise.all([
          fetchAuthQuery<{ participantCount: number } | null>(
            q.challenges.getByIdWithCount,
            { challengeId: a.challengeId },
          ),
          fetchAuthQuery<InvitedUser[]>(q.participations.getRecent, {
            challengeId: a.challengeId,
            limit: ROSTER_SHOWN,
          }),
        ]);
        return mobileJson({
          count: challenge?.participantCount ?? people.length,
          people: people.map((person) => ({
            id: person.id,
            name: person.name || person.username,
            avatarUrl: person.avatarUrl || null,
          })),
        });
      }

      case "invites":
      case "createInvite":
      case "sendInvites": {
        const ctx = await homeData.context(a.today);
        const challenge = [ctx.challenge, ...ctx.upcoming].find(
          (c) => c?.id === a.challengeId,
        );
        if (!challenge) return reject(403);

        const buildInviteUrl = (code: string | null) =>
          code
            ? `${requestOrigin}/challenges/${a.challengeId}/invite/${code}`
            : null;

        if (a.action === "invites") {
          const [code, invited] = await Promise.all([
            fetchAuthQuery<string | null>(q.challengeInvites.getMyInviteCode, {
              challengeId: a.challengeId,
            }),
            fetchAuthQuery<InvitedUser[]>(q.participations.getInvitedUsers, {
              userId: viewer._id,
              challengeId: a.challengeId,
            }),
          ]);
          return mobileJson({
            challengeId: challenge.id,
            challengeName: challenge.name,
            code,
            inviteUrl: buildInviteUrl(code),
            invited: invited.map((person) => ({
              id: person.id,
              username: person.username,
              name: person.name ?? null,
              avatarUrl:
                person.avatarUrl && person.avatarUrl.length > 0
                  ? person.avatarUrl
                  : null,
              joinedAt: person.joinedAt,
            })),
          });
        }

        if (a.action === "createInvite") {
          const code = await mutate<string>(
            m.challengeInvites.getOrCreateInviteCode,
            { challengeId: a.challengeId },
          );
          return mobileJson({
            code,
            inviteUrl: buildInviteUrl(code),
          });
        }

        const seen = new Set<string>();
        const uniqueEmails: string[] = [];
        for (const email of a.emails) {
          const lower = email.toLowerCase();
          if (!seen.has(lower)) {
            seen.add(lower);
            uniqueEmails.push(email);
          }
        }

        const result = await mutate<{ sentCount: number; failedCount: number }>(
          m.challengeInvites.sendInviteEmails,
          {
            challengeId: a.challengeId,
            emails: uniqueEmails,
            origin: requestOrigin,
          },
        );
        const code = await fetchAuthQuery<string | null>(
          q.challengeInvites.getMyInviteCode,
          { challengeId: a.challengeId },
        );
        return mobileJson({
          sentCount: result.sentCount,
          failedCount: result.failedCount,
          code,
          inviteUrl: buildInviteUrl(code),
        });
      }

      case "stravaStart": {
        if (!isStravaConfigured()) {
          return reject(503);
        }
        const state = createStravaOAuthState(viewer._id);
        if (!state) {
          return reject(503);
        }
        const redirectUri = `${requestOrigin}/api/v1/account/strava/callback`;
        const authorize = new URL("https://www.strava.com/oauth/authorize");
        authorize.searchParams.set(
          "client_id",
          process.env.NEXT_PUBLIC_STRAVA_CLIENT_ID!,
        );
        authorize.searchParams.set("redirect_uri", redirectUri);
        authorize.searchParams.set("response_type", "code");
        authorize.searchParams.set("scope", "activity:read_all");
        authorize.searchParams.set("state", state);

        return mobileJson({
          authorizeUrl: authorize.toString(),
          state,
          callbackScheme: STRAVA_IOS_CALLBACK_SCHEME,
        });
      }

      case "stravaComplete": {
        if (!isStravaConfigured()) {
          return reject(503);
        }
        const verified = verifyStravaOAuthState(a.state);
        if (!verified || verified.userId !== viewer._id) {
          return reject(403);
        }

        const tokenResponse = await fetch("https://www.strava.com/oauth/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client_id: process.env.NEXT_PUBLIC_STRAVA_CLIENT_ID,
            client_secret: process.env.STRAVA_CLIENT_SECRET,
            code: a.code,
            grant_type: "authorization_code",
          }),
        });

        if (!tokenResponse.ok) {
          console.error(
            "[ios/account] Strava token exchange failed:",
            tokenResponse.status,
          );
          return reject(502);
        }

        const parsedToken = stravaTokenSchema.safeParse(
          await tokenResponse.json().catch(() => null),
        );
        if (!parsedToken.success) {
          console.error("[ios/account] Invalid Strava token payload");
          return reject(502);
        }

        const tokenData = parsedToken.data;
        await mutate(m.integrations.connectStrava, {
          accessToken: tokenData.access_token,
          refreshToken: tokenData.refresh_token,
          expiresAt: tokenData.expires_at,
          athleteId: tokenData.athlete.id,
        });

        return mobileJson({
          connected: true,
          athleteId: tokenData.athlete.id,
        });
      }

      case "stravaDisconnect": {
        const integrations = await fetchAuthQuery<IntegrationDoc[]>(
          q.integrations.getByUser,
          { userId: viewer._id },
        );
        const activeStrava = integrations.find(
          (i) => i.service === "strava" && !i.revoked,
        );
        if (activeStrava) {
          await mutate(m.integrations.unlinkStrava, {});
        }
        return mobileJson({ connected: false });
      }

      case "blocked":
        return mobileJson({
          people: await fetchAuthQuery<BlockedPerson[]>(q.blocks.list, {}),
        });

      case "block":
      case "unblock":
        return mobileJson(
          await mutate<{ blocked: boolean }>(m.blocks[a.action], {
            userId: a.userId,
          }),
        );

      case "deleteAccount":
        return mobileJson(
          await mutate<{ deleted: boolean }>(
            m.accountDeletion.deleteMyAccount,
            { confirm: a.confirm },
          ),
        );
    }
  } catch (error) {
    console.error("[ios/account] request failed", {
      action: a.action,
      errorType: error instanceof Error ? error.name : "unknown",
    });
    return reject(503);
  }
}
