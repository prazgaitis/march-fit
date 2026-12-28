import { writeFileSync } from "node:fs";
import { internal } from "@repo/backend/_generated/api";
import type { Id } from "@repo/backend/_generated/dataModel";
import { needsSummary } from "../../../../packages/backend/lib/adminSummary";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { insertTestActivity } from "../helpers/activities";
import {
  createTestActivityType,
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestUser,
} from "../helpers/convex";

const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock("../../../../packages/backend/lib/resend", () => ({ resend: { sendEmail } }));

const HOUR = 60 * 60 * 1000;
const today = () => Math.floor(Date.now() / (24 * HOUR)) * 24 * HOUR;
let t: ReturnType<typeof createTestContext>;
let challengeId: Id<"challenges">;
let member: Id<"users">;
let owner: Id<"users">;
let typeId: Id<"activityTypes">;

beforeEach(async () => {
  sendEmail.mockReset();
  t = createTestContext();
  owner = await createTestUser(t, { email: "owner@example.com", username: "owner", name: "Owner" });
  const admin = await createTestUser(t, { email: "admin@example.com", username: "admin", name: "Admin" });
  const left = await createTestUser(t, { email: "left@example.com", username: "left", name: "Left" });
  member = await createTestUser(t, { email: "member@example.com", username: "member", name: "Sam <b>" });
  challengeId = await createTestChallenge(t, owner);
  await createTestParticipation(t, admin, challengeId, { role: "admin" });
  await createTestParticipation(t, left, challengeId, { role: "admin", leftAt: 1 });
  await createTestParticipation(t, member, challengeId);
  typeId = await createTestActivityType(t, challengeId, { name: "Hi-Intensity Cardio" });
});
afterEach(() => vi.useRealTimers());

const log = (over: Record<string, unknown> = {}) =>
  t.run((ctx) =>
    insertTestActivity(ctx as never, {
      userId: member,
      challengeId,
      activityTypeId: typeId,
      loggedDate: today(),
      metrics: { minutes: 150 },
      pointsEarned: 135,
      source: "manual",
      flagged: false,
      adminCommentVisibility: "internal",
      resolutionStatus: "pending",
      createdAt: Date.now(),
      updatedAt: 1,
      ...over,
    }),
  );
const feedback = (over: Record<string, unknown> = {}) =>
  t.run((ctx) =>
    ctx.db.insert("feedback", {
      challengeId,
      userId: member,
      type: "bug",
      description: "The feed is stuck",
      status: "open",
      createdAt: Date.now(),
      updatedAt: 1,
      ...over,
    }),
  );
const send = () => t.mutation(internal.mutations.adminSummary.sendForChallenge, { challengeId });
const emails = () => sendEmail.mock.calls.map(([, email]) => email as { to: string; subject: string; html: string });

it("sends nothing when there is nothing to review", async () => {
  await log({ metrics: { minutes: 20 }, pointsEarned: 18 });
  await feedback({ createdAt: Date.now() - 30 * HOUR });
  expect(await send()).toBe(0);
  expect(sendEmail).not.toHaveBeenCalled();
});

it("tells the creator and current admins what is waiting", async () => {
  const flagged = await log({
    flagged: true,
    flaggedAt: Date.now() - 50 * HOUR,
    flaggedReason: "Too long?",
    metrics: { minutes: 20 },
    pointsEarned: 18,
  });
  const unusual = await log();
  await log({ createdAt: Date.now() - 30 * HOUR });
  await feedback();
  expect(await send()).toBe(2);
  expect(emails().map((e) => e.to).sort()).toEqual(["admin@example.com", "owner@example.com"]);
  const [{ subject, html }] = emails();
  if (process.env.EMAIL_PREVIEW) writeFileSync(process.env.EMAIL_PREVIEW, html);
  expect(subject).toBe("Test Challenge: 1 flag waiting, 1 unusual, 1 new feedback");
  expect(html).toContain(`/admin/flagged-activities/${flagged}`);
  expect(html).toContain(`/admin/flagged-activities/${unusual}`);
  expect(html).toContain("(2 days ago)");
  expect(html).toContain("Too long?");
  expect(html).toContain("Sam &lt;b&gt;");
  expect(html).not.toContain("Sam <b>");
});

it("never tells an admin about a report on them", async () => {
  await feedback({ type: "report", reportedUserId: owner });
  await send();
  expect(emails().map((e) => e.to)).toEqual(["admin@example.com"]);
});

it("covers running challenges only", async () => {
  const challenge = (await t.run((ctx) => ctx.db.get(challengeId)))!;
  const on = (day: string, over = {}) => needsSummary({ ...challenge, ...over }, Date.parse(`${day}T13:00:00Z`));
  expect(["2023-12-31", "2024-01-01", "2024-01-31", "2024-02-03", "2024-02-04"].map((d) => on(d))).toEqual([
    false, true, true, true, false,
  ]);
  expect(on("2024-01-15", { finishedAt: 1 })).toBe(false);
});

it("runs each challenge from the daily job", async () => {
  vi.useFakeTimers({ now: Date.parse("2024-01-10T13:00:00Z") });
  await log({ flagged: true, flaggedAt: Date.now() });
  await t.mutation(internal.mutations.adminSummary.sendDaily, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(emails()).toHaveLength(2);
});
