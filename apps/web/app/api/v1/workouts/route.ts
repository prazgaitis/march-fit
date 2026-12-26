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
import {
  activityStats,
  activityTitle,
  pointsBreakdown,
} from "@/lib/activity-summary";
import { decodePolyline } from "@/lib/polyline";
import { activityNoteFields } from "@/lib/rich-text-utils";
import {
  getOptimizedMediaUrl,
  getOptimizedVideoPlaybackUrl,
  isOptimizedVideo,
  resolveMediaIds,
} from "@/lib/media-optimizer";
import { formatDateOnlyFromUtcMs } from "@/lib/date-only";

type Sport = {
  _id: string;
  name: string;
  kind?: string;
  isNegative: boolean;
  scoringConfig?: { unit?: string };
};

type MediaItem = {
  id: string;
  source: "optimized" | "legacy" | "storage" | "url";
  ref: string;
  kind: "image" | "video";
  url: string;
  posterUrl?: string;
};

const MAX_MEDIA_ITEMS = 10;
const id = z.string().min(1).max(128);
const text = z.string().trim().min(1).max(2000);
const editableNotes = z.string().max(2000);
const day = z.iso.date();
const cfMediaId = z.string().regex(/^(cfi|cfs):[a-zA-Z0-9-]+$/);
const keptMediaItem = z.object({
  source: z.enum(["optimized", "legacy", "storage", "url"]),
  ref: z.string().min(1).max(2048),
});

const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("upload"),
    kind: z.enum(["image", "video"]).default("image"),
  }),
  z.object({ action: z.literal("types"), day }),
  z.object({
    action: z.literal("log"),
    day,
    typeId: id,
    value: z.number().positive().optional(),
    notes: text.optional(),
    mediaIds: z.array(cfMediaId).max(MAX_MEDIA_ITEMS).optional(),
    tags: z.array(id).max(10),
  }),
  z.object({
    action: z.enum(["detail", "delete", "repost"]),
    activityId: id,
  }),
  z.object({
    action: z.literal("flag"),
    activityId: id,
    text,
  }),
  z.object({
    action: z.literal("edit"),
    activityId: id,
    day: day.optional(),
    typeId: id.optional(),
    value: z.number().positive().optional(),
    notes: editableNotes.optional(),
    tags: z.array(id).max(10).optional(),
    keptMedia: z.array(keptMediaItem).max(MAX_MEDIA_ITEMS).optional(),
    addedMediaIds: z.array(cfMediaId).max(MAX_MEDIA_ITEMS).optional(),
  }),
]);

const input = z.intersection(
  z.object({ challengeId: id, today: day }),
  command,
);

const q = api.queries;
const m = api.mutations;
const reject = (status = 400) => new Response(null, { status });

function isVideoUrl(url: string): boolean {
  return (
    url.includes(".mp4") ||
    url.includes(".mov") ||
    url.includes(".webm") ||
    url.includes("video")
  );
}

function buildDetailMedia(
  act: {
    mediaIds?: string[];
    optimizedMediaIds?: string[];
    cloudinaryPublicIds?: string[];
    imageUrl?: string;
  },
  mediaUrls: string[],
): MediaItem[] {
  const items: MediaItem[] = [];
  const storageIds = act.mediaIds ?? [];
  for (let i = 0; i < mediaUrls.length; i++) {
    const url = mediaUrls[i];
    const ref = storageIds[i] ?? "";
    items.push({
      id: `storage:${ref || i}`,
      source: "storage",
      ref,
      kind: isVideoUrl(url) ? "video" : "image",
      url,
    });
  }

  for (const mediaId of resolveMediaIds(act)) {
    const isCf = mediaId.startsWith("cfi:") || mediaId.startsWith("cfs:");
    const isVideo = isOptimizedVideo(mediaId);
    if (isVideo) {
      const { hls, poster } = getOptimizedVideoPlaybackUrl(mediaId);
      items.push({
        id: `${isCf ? "opt" : "legacy"}:${mediaId}`,
        source: isCf ? "optimized" : "legacy",
        ref: mediaId,
        kind: "video",
        url: hls,
        posterUrl: poster,
      });
    } else {
      items.push({
        id: `${isCf ? "opt" : "legacy"}:${mediaId}`,
        source: isCf ? "optimized" : "legacy",
        ref: mediaId,
        kind: "image",
        url: getOptimizedMediaUrl(mediaId, "full"),
      });
    }
  }

  if (act.imageUrl && items.length === 0) {
    items.push({
      id: "url:0",
      source: "url",
      ref: act.imageUrl,
      kind: isVideoUrl(act.imageUrl) ? "video" : "image",
      url: act.imageUrl,
    });
  }

  return items;
}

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
    const challenge = live
      ? ctx.challenge
      : ctx.history.find((c) => c.id === challengeId);
    if (!challenge) return reject(403);

    const userId = ctx.account;
    const member = (target: string) => homeData.member(challengeId, target);
    const inChallengeRange = (d: string) =>
      d >= challenge.start && d <= today && d <= challenge.end;

    switch (a.action) {
      case "upload":
        return mobileJson(
          await fetchAuthAction(
            api.actions.cloudflareMedia.createDirectUploadUrl,
            { kind: a.kind },
          ),
        );

      case "types":
      case "log": {
        if (a.action === "log" && !live) return reject(403);
        if (!inChallengeRange(a.day)) return reject(403);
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
        const tags = a.tags.filter((tagId) => tagId !== userId);
        if (tags.length && !(await Promise.all(tags.map(member))).every(Boolean))
          return reject(403);

        return mobileJson(
          await mutate(m.activities.log, {
            challengeId,
            source: "manual",
            activityTypeId: type.id,
            loggedDate: a.day,
            metrics: type.unit ? { [type.unit]: a.value } : {},
            notes: a.notes,
            taggedUserIds: tags,
            optimizedMediaIds: a.mediaIds?.length ? a.mediaIds : undefined,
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
        const media = buildDetailMedia(act, row.mediaUrls);
        const bonuses = act.triggeredBonuses ?? [];
        const unit =
          ((row.activityType.scoringConfig as Record<string, unknown> | undefined)
            ?.unit as string | undefined) ?? null;

        return mobileJson({
          author: row.user,
          sport: row.activityType.name,
          activityTypeId: row.activityType.id,
          unit,
          day: formatDateOnlyFromUtcMs(act.loggedDate),
          challengeStart: challenge.start,
          challengeEnd: challenge.end,
          archived: !live,
          ...activityNoteFields(act.notes),
          source: act.source,
          ...activityTitle(act, row.activityType),
          stats: activityStats(act, row.activityType),
          breakdown: pointsBreakdown(act, row.activityType),
          localTime: act.localTime,
          // Null unless the viewer owns the workout.
          route: row.route ? decodePolyline(row.route) : null,
          points: act.pointsEarned,
          bonuses,
          owner: row.isOwner,
          reposts: row.reposts ?? 0,
          repostedByUser: row.repostedByUser ?? false,
          likes: row.likes ?? 0,
          comments: row.comments ?? 0,
          likedByUser: row.likedByUser ?? false,
          taggedUsers: (
            (row.taggedUsers ?? []) as Array<{
              id: string;
              username: string;
              name: string | null;
            }>
          ).map((u) => ({
            id: u.id,
            username: u.username,
            name: u.name,
          })),
          metrics: Object.entries(act.metrics ?? {})
            .filter(([, v]) => typeof v === "number")
            .map(([key, value]) => ({ key, value })),
          media,
          photos: media
            .filter((item) => item.kind === "image")
            .map((item) => item.url),
        });
      }

      case "repost": {
        const result = await mutate<{ reposted: boolean }>(m.reposts.toggle, {
          activityId,
        });
        const delta =
          result.reposted === row.repostedByUser
            ? 0
            : result.reposted
              ? 1
              : -1;
        return mobileJson({
          reposted: result.reposted,
          reposts: Math.max(0, (row.reposts ?? 0) + delta),
        });
      }

      case "flag": {
        if (row.isOwner) return reject(403);
        return mobileJson(
          await mutate(m.activities.flagActivity, {
            activityId,
            reason: a.text,
          }),
        );
      }

      case "delete": {
        if (!row.isOwner) return reject(403);
        await mutate(m.activities.remove, { activityId });
        return mobileJson({ deleted: true });
      }

      case "edit": {
        if (!row.isOwner) return reject(403);

        const currentDay = formatDateOnlyFromUtcMs(row.activity.loggedDate);
        const targetDay = a.day ?? currentDay;
        if (a.day && !inChallengeRange(a.day)) return reject(403);

        let effectiveUnit =
          ((row.activityType.scoringConfig as Record<string, unknown> | undefined)
            ?.unit as string | undefined) ?? null;
        let nextActivityTypeId: string | undefined;

        if (a.typeId && a.typeId !== row.activityType.id) {
          const types = await fetchAuthQuery<Sport[]>(
            q.activityTypes.getVisibleByChallengeId,
            { challengeId, todayDateMs: Date.parse(targetDay) },
          );
          const match = types.find(
            (t) =>
              t._id === a.typeId &&
              t.kind !== "bonus" &&
              !t.isNegative &&
              t.kind !== "penalty",
          );
          if (!match) return reject();
          nextActivityTypeId = match._id;
          effectiveUnit = match.scoringConfig?.unit || null;
        }

        let nextMetrics: Record<string, unknown> | undefined;
        if (effectiveUnit) {
          if (a.value !== undefined) {
            nextMetrics = { [effectiveUnit]: a.value };
          } else if (nextActivityTypeId) {
            // Changing to an activity type with a required unit requires a value
            return reject();
          }
        } else if (nextActivityTypeId) {
          nextMetrics = {};
        }

        let nextTags: string[] | undefined;
        if (a.tags !== undefined) {
          nextTags = a.tags.filter((tagId) => tagId !== userId);
          if (
            nextTags.length &&
            !(await Promise.all(nextTags.map(member))).every(Boolean)
          ) {
            return reject(403);
          }
        }

        const payload: Record<string, unknown> = { activityId };
        if (a.notes !== undefined) payload.notes = a.notes.trim();
        if (a.day !== undefined) payload.loggedDate = a.day;
        if (nextActivityTypeId) payload.activityTypeId = nextActivityTypeId;
        if (nextMetrics !== undefined) payload.metrics = nextMetrics;
        if (nextTags !== undefined) payload.taggedUserIds = nextTags;

        if (a.keptMedia !== undefined || a.addedMediaIds !== undefined) {
          const act = row.activity;
          const originalMediaIds = act.mediaIds ?? [];
          const originalOptimizedIds = act.optimizedMediaIds ?? [];
          const originalLegacyIds = resolveMediaIds(act).filter(
            (item) => !item.startsWith("cfi:") && !item.startsWith("cfs:"),
          );
          const originalImageUrl = act.imageUrl ?? null;

          const kept = a.keptMedia ?? [];
          const added = a.addedMediaIds ?? [];
          if (kept.length + added.length > MAX_MEDIA_ITEMS) return reject();

          // Verify every kept media item actually belongs to this activity
          for (const item of kept) {
            if (
              item.source === "storage" &&
              !originalMediaIds.includes(item.ref as never)
            ) {
              return reject(403);
            }
            if (
              item.source === "optimized" &&
              !originalOptimizedIds.includes(item.ref)
            ) {
              return reject(403);
            }
            if (
              item.source === "legacy" &&
              !originalLegacyIds.includes(item.ref)
            ) {
              return reject(403);
            }
            if (item.source === "url" && item.ref !== originalImageUrl) {
              return reject(403);
            }
          }

          const finalMediaIds = kept
            .filter((item) => item.source === "storage")
            .map((item) => item.ref);
          const finalOptimizedIds = [
            ...kept
              .filter((item) => item.source === "optimized")
              .map((item) => item.ref),
            ...added,
          ];
          const finalLegacyIds = kept
            .filter((item) => item.source === "legacy")
            .map((item) => item.ref);
          const keptUrl = kept.find((item) => item.source === "url")?.ref ?? null;

          const listChanged = (next: string[], prev: string[]) =>
            next.length !== prev.length || next.some((v, i) => v !== prev[i]);

          if (listChanged(finalMediaIds, originalMediaIds as string[])) {
            payload.mediaIds = finalMediaIds;
          }
          if (listChanged(finalOptimizedIds, originalOptimizedIds)) {
            payload.optimizedMediaIds = finalOptimizedIds;
          }
          if (listChanged(finalLegacyIds, originalLegacyIds)) {
            payload.cloudinaryPublicIds = finalLegacyIds;
          }
          if (keptUrl !== originalImageUrl) {
            payload.imageUrl = keptUrl;
          }
        }

        const result = await mutate<{ success: boolean; pointsEarned: number }>(
          m.activities.editActivity,
          payload,
        );
        return mobileJson({ ok: true, pointsEarned: result.pointsEarned });
      }
    }
  } catch {
    return reject(422);
  }
}
