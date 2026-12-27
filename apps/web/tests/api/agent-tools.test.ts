import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateApiKey } from "../../../../packages/backend/lib/apiKey";
import { insertTestActivity } from "../helpers/activities";
import {
  createTestActivityType,
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser,
} from "../helpers/convex";

type Tool = (input: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;
type Shape = Record<string, { safeParse(value: unknown): { success: boolean } }>;
const { tools, inputs, handler } = vi.hoisted(() => ({
  tools: new Map<string, unknown>(),
  inputs: new Map<string, unknown>(),
  handler: vi.fn(),
}));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), setTag: vi.fn(), setUser: vi.fn() }));
vi.mock("mcp-handler", () => ({
  createMcpHandler: (register: (server: unknown) => void) => {
    register({
      registerTool: (name: string, config: { inputSchema?: unknown }, run: unknown) => {
        tools.set(name, run);
        inputs.set(name, config.inputSchema);
      },
    });
    return handler;
  },
}));

/** Runs the agent tools against the real API code, as a challenge admin who isn't its creator. */
async function setup() {
  process.env.CONVEX_SITE_URL = "https://backend.convex.site";
  const t = createTestContext();
  const creator = await createTestUser(t, { email: "creator@example.com", username: "creator" });
  const admin = await createTestUser(t, { email: "admin@example.com", username: "admin" });
  const member = await createTestUser(t, { email: "member@example.com", username: "member" });
  const challengeId = await createTestChallenge(t, creator);
  await createTestParticipation(t, admin, challengeId, { role: "admin" });
  const participation = await createTestParticipation(t, member, challengeId, { totalPoints: 90 });
  const perMinute = (name: string, pointsPerUnit: number) =>
    createTestActivityType(t, challengeId, {
      name,
      scoringConfig: { type: "unit_based", unit: "minutes", pointsPerUnit },
      contributesToStreak: false,
    });
  const high = await perMinute("High", 0.9);
  const low = await perMinute("Low", 0.6);
  const activityId = await t.run((ctx) =>
    insertTestActivity(ctx as never, {
      userId: member,
      challengeId,
      activityTypeId: high,
      loggedDate: Date.UTC(2024, 0, 5),
      metrics: { minutes: 100 },
      pointsEarned: 90,
      source: "manual",
      flagged: true,
      flaggedAt: 1,
      flaggedReason: "Too much",
      adminCommentVisibility: "internal",
      resolutionStatus: "pending",
      createdAt: 1,
      updatedAt: 1,
    }),
  );
  const { rawKey, keyHash, keyPrefix } = await generateApiKey();
  await t.run((ctx) =>
    ctx.db.insert("apiKeys", { userId: admin, keyHash, keyPrefix, name: "Agent", createdAt: 1 }),
  );
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => t.fetch(url.pathname + url.search, { ...init, cache: undefined }));

  const { POST } = await import("@/app/api/mcp/route");
  const call = async (name: string, input: Record<string, unknown>) => {
    const shape = inputs.get(name) as Shape;
    for (const [key, value] of Object.entries(input)) {
      if (!shape[key]?.safeParse(value).success) throw new Error(`${name} doesn't accept ${key}`);
    }
    let text = "";
    let failure: unknown;
    handler.mockImplementationOnce(async () => {
      try {
        text = (await (tools.get(name) as Tool)(input)).content[0].text;
      } catch (error) {
        failure = error;
      }
      return new Response();
    });
    await POST(
      new Request("https://march.fit/api/mcp", { method: "POST", headers: { Authorization: `Bearer ${rawKey}` } }),
    );
    if (failure) throw failure;
    return JSON.parse(text);
  };
  const activity = async () => (await t.run((ctx) => ctx.db.get(activityId)))!;
  const total = async () => (await t.run((ctx) => ctx.db.get(participation)))!.totalPoints;
  return { t, call, challengeId, activityId, high, low, member, activity, total };
}

describe("agent tools", () => {
  let w: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    w = await setup();
  });

  it("recalculates points when the type changes", async () => {
    const result = await w.call("admin_edit_activity", { activityId: w.activityId, activityTypeId: w.low });
    expect(result.pointsEarned).toBeCloseTo(60);
    expect((await w.activity()).pointsEarned).toBeCloseTo(60);
    expect(await w.total()).toBeCloseTo(60);
  });

  it("recalculates points when the metrics change", async () => {
    await w.call("admin_edit_activity", { activityId: w.activityId, metrics: { minutes: 50 } });
    expect((await w.activity()).pointsEarned).toBeCloseTo(45);
    expect(await w.total()).toBeCloseTo(45);
  });

  it("lets an admin set the points", async () => {
    await w.call("admin_edit_activity", { activityId: w.activityId, activityTypeId: w.low, pointsEarned: 10 });
    expect((await w.activity()).pointsEarned).toBe(10);
    expect(await w.total()).toBe(10);
  });

  it("keeps points when only the notes change", async () => {
    await w.t.run((ctx) => ctx.db.patch(w.activityId, { pointsEarned: 12 }));
    await w.call("admin_edit_activity", { activityId: w.activityId, notes: "Checked" });
    expect(await w.activity()).toMatchObject({ pointsEarned: 12, notes: "Checked" });
  });

  it("doesn't rescore points the challenge awarded", async () => {
    await w.t.run((ctx) => ctx.db.patch(w.activityId, { source: "mini_game" }));
    await w.call("admin_edit_activity", { activityId: w.activityId, activityTypeId: w.low });
    expect((await w.activity()).pointsEarned).toBe(90);
  });

  it("sends the member a comment", async () => {
    await w.call("add_admin_comment", {
      activityId: w.activityId,
      comment: "Please add your heart rate",
      visibility: "participant",
    });
    const sent = await w.t.run((ctx) => ctx.db.query("notifications").collect());
    expect(sent).toMatchObject([{ userId: w.member, type: "admin_comment" }]);
  });

  it("sets and clears the announcement", async () => {
    const shown = async () => (await w.t.run((ctx) => ctx.db.get(w.challengeId)))!.announcement;
    const { challengeId } = w;
    await w.call("set_announcement", { challengeId, announcement: "Week 2" });
    expect(await shown()).toBe("Week 2");
    await w.call("set_announcement", { challengeId, announcement: null });
    expect(await shown()).toBeUndefined();
    await w.call("update_challenge", { challengeId, announcement: "Week 3" });
    expect(await shown()).toBe("Week 3");
    await w.call("update_challenge", { challengeId, announcement: null });
    expect(await shown()).toBeUndefined();
  });

  it("lists resolved flags with the decision", async () => {
    const { challengeId, activityId } = w;
    const totalOf = async (status?: string) =>
      (await w.call("list_flagged_activities", { challengeId, ...(status ? { status } : {}) })).total;
    expect([await totalOf("pending"), await totalOf("resolved"), await totalOf()]).toEqual([1, 0, 1]);
    await w.call("resolve_flagged_activity", { activityId, status: "resolved", notes: "Looks right" });
    expect([await totalOf("pending"), await totalOf("resolved"), await totalOf()]).toEqual([0, 1, 1]);
    const { items } = await w.call("list_flagged_activities", { challengeId, status: "resolved" });
    expect(items[0].activity).toMatchObject({ flaggedReason: "Too much", resolutionNotes: "Looks right" });
  });

  const log = (over: Record<string, unknown> = {}) =>
    w.t.run((ctx) =>
      insertTestActivity(ctx as never, {
        userId: w.member,
        challengeId: w.challengeId,
        activityTypeId: w.high,
        loggedDate: Date.UTC(2024, 0, 6),
        metrics: { minutes: 100 },
        pointsEarned: 90,
        source: "manual",
        flagged: false,
        adminCommentVisibility: "internal",
        resolutionStatus: "pending",
        createdAt: Date.UTC(2024, 0, 6),
        updatedAt: 1,
        ...over,
      }),
    );
  const notified = async () => (await w.t.run((ctx) => ctx.db.query("notifications").collect())).map((n) => n.type);

  it("gives the evidence, the rule and similar past decisions", async () => {
    const past = await log({ flaggedAt: 2, flaggedReason: "No heart rate" });
    await w.call("decide_flagged_activity", {
      activityId: past,
      activityTypeId: w.low,
      message: "Please add heart rate",
      internalNotes: "No heart rate",
    });
    const sameDay = await log({ loggedDate: Date.UTC(2024, 0, 5), metrics: { minutes: 10 }, pointsEarned: 9 });
    await w.t.run(async (ctx) => {
      await ctx.db.patch(w.activityId, { optimizedMediaIds: ["cfi:photo1"] });
      await ctx.db.insert("comments", {
        parentType: "activity",
        activityId: w.activityId,
        userId: w.member,
        content: "It was a race",
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.insert("heartRateSettings", { userId: w.member, maxHeartRate: 180, updatedAt: 1 });
    });

    const review = await w.call("get_flagged_activity", { activityId: w.activityId });
    expect(review).toMatchObject({
      rule: { name: "High", scoringConfig: { pointsPerUnit: 0.9 } },
      challengeWeek: expect.any(Number),
      heartRate: { memberMax: 180 },
      comments: [{ byMember: true, content: "It was a race" }],
      sameDay: [{ activityId: sameDay, pointsEarned: 9 }],
      pastDecisions: [
        {
          activityId: past,
          flagReason: "No heart rate",
          comments: ["Please add heart rate"],
          resolutionNotes: "No heart rate",
          changes: [{ activityType: { from: "High", to: "Low" } }],
        },
      ],
    });
    expect(review.photos).toHaveLength(1);
    expect(review.photos[0]).toContain("photo1");
  });

  it("saves a whole decision at once", async () => {
    const result = await w.call("decide_flagged_activity", {
      activityId: w.activityId,
      activityTypeId: w.low,
      message: "Moved to low intensity",
      internalNotes: "Average was 120",
    });
    expect(result).toMatchObject({ status: "resolved" });
    expect(result.pointsEarned).toBeCloseTo(60);
    expect(await w.total()).toBeCloseTo(60);
    expect(await w.activity()).toMatchObject({
      flagged: false,
      adminComment: "Moved to low intensity",
      resolutionNotes: "Average was 120",
    });
    expect(await notified()).toEqual(["admin_edit", "admin_comment"]);
  });

  it("approves without telling the member, or waits for a reply", async () => {
    await w.call("decide_flagged_activity", { activityId: w.activityId });
    expect(await w.activity()).toMatchObject({ flagged: false, pointsEarned: 90, resolutionStatus: "resolved" });
    expect(await notified()).toEqual([]);
    await w.call("decide_flagged_activity", { activityId: w.activityId, message: "Any proof?", waitForReply: true });
    expect(await w.activity()).toMatchObject({ flagged: true, resolutionStatus: "pending" });
  });

  it("saves nothing when part of a decision fails", async () => {
    await expect(
      w.call("decide_flagged_activity", { activityId: w.activityId, loggedDate: "soon", message: "Moved" }),
    ).rejects.toThrow();
    expect(await w.activity()).toMatchObject({ flagged: true, pointsEarned: 90 });
    expect(await notified()).toEqual([]);
  });

  it("lists unusual activities until they are flagged or reviewed", async () => {
    const unusual = async () => {
      const { items } = await w.call("list_unusual_activities", { challengeId: w.challengeId });
      return items.map((item: { activity: { id: string } }) => item.activity.id);
    };
    const id = await log({ metrics: { minutes: 150 }, pointsEarned: 135 });
    await log({ metrics: { minutes: 20 }, pointsEarned: 18, loggedDate: Date.UTC(2024, 0, 7) });
    // The flagged one from setup is already in the queue.
    expect(await unusual()).toEqual([id]);
    await w.call("decide_flagged_activity", { activityId: id });
    expect(await unusual()).toEqual([]);
    expect((await w.call("list_flagged_activities", { challengeId: w.challengeId, status: "resolved" })).total).toBe(1);
  });

  it("keeps scores and decisions from members", async () => {
    const { api } = await import("@repo/backend");
    const asMember = w.t.withIdentity({ subject: "member", email: "member@example.com" });
    const { challengeId, activityId } = w;
    await log({ metrics: { minutes: 150 }, pointsEarned: 135 });
    expect(await asMember.query(api.queries.flagReview.getSusScore, { activityId })).toBeNull();
    expect(await asMember.query(api.queries.flagReview.listUnusual, { challengeId })).toEqual([]);
    const asAdmin = w.t.withIdentity({ subject: "admin", email: "admin@example.com" });
    expect((await asAdmin.query(api.queries.flagReview.getSusScore, { activityId }))?.score).toBeGreaterThan(0);
    expect(await asAdmin.query(api.queries.flagReview.listUnusual, { challengeId })).toHaveLength(1);
  });

  it("deletes a member's activity", async () => {
    await w.call("delete_activity", { activityId: w.activityId });
    expect((await w.activity()).deletedReason).toBe("admin_delete");
    expect(await w.total()).toBe(0);
    const history = await w.t.run((ctx) => ctx.db.query("activityFlagHistory").collect());
    expect(history).toMatchObject([{ payload: { action: "deleted" } }]);
  });

  it("refuses scoring rules that can only give zero", async () => {
    const create = (scoringConfig: Record<string, unknown>) =>
      w.call("create_activity_type", {
        challengeId: w.challengeId,
        name: "New",
        scoringConfig,
        contributesToStreak: true,
        isNegative: false,
      });
    await expect(create({ type: "fixed", points: 10 })).rejects.toThrow("always give 0 points");
    await expect(create({ type: "per_unit", metric: "miles", pointsPerUnit: 5 })).rejects.toThrow("always give 0");
    expect(await create({ type: "completion", fixedPoints: 10 })).toHaveProperty("id");
    expect(await create({ type: "unit_based", unit: "miles", pointsPerUnit: 5 })).toHaveProperty("id");
  });
});
