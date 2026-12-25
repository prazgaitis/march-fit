import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { api, internal } from "@repo/backend/_generated/api";
import type { Id } from "@repo/backend/_generated/dataModel";
import { encryptKey } from "../../../../packages/backend/lib/stripe";
import { refundLabel } from "@/lib/refund-label";
import {
  createTestChallenge,
  createTestContext,
  createTestParticipation,
  createTestPaymentConfig,
  createTestPaymentRecord,
  createTestUser,
} from "../helpers/convex";

const LIVE = "whsec_live_secret";
const TEST = "whsec_test_secret";
const SESSION = "cs_live_1";

describe("Stripe webhook", () => {
  let t: ReturnType<typeof createTestContext>;
  let userId: Id<"users">;
  let challengeId: Id<"challenges">;

  beforeEach(async () => {
    t = createTestContext();
    const owner = await createTestUser(t, { email: "owner@example.com", username: "owner" });
    userId = await createTestUser(t, { email: "member@example.com", username: "member" });
    challengeId = await createTestChallenge(t, owner as string);
  });

  const configure = (overrides = {}) =>
    createTestPaymentConfig(t, challengeId as string, {
      testMode: false,
      stripeWebhookSecret: encryptKey(LIVE),
      stripeTestWebhookSecret: encryptKey(TEST),
      ...overrides,
    });
  const startCheckout = (stripeCheckoutSessionId = SESSION) =>
    t.mutation(internal.mutations.payments.prepareCheckout, {
      userId, challengeId, stripeCheckoutSessionId, amountInCents: 3000, currency: "usd",
    });
  const send = (
    type: string,
    { secret = LIVE, livemode = true, session = {} }: { secret?: string; livemode?: boolean; session?: object } = {},
  ) => {
    const body = JSON.stringify({
      id: "evt_1", object: "event", type, livemode,
      data: { object: {
        id: SESSION, object: "checkout.session", payment_status: "paid", amount_total: 5000,
        payment_intent: "pi_1", customer: null, customer_email: "member@example.com",
        metadata: { challengeId, userId }, ...session,
      } },
    });
    const time = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", secret).update(`${time}.${body}`).digest("hex");
    return t.fetch("/stripe/webhook", {
      method: "POST", body, headers: { "stripe-signature": `t=${time},v1=${signature}` },
    });
  };
  const refund = (
    refunded: number,
    { charge = {}, ...options }: { charge?: object; secret?: string; livemode?: boolean } = {},
  ) =>
    send("charge.refunded", {
      ...options,
      session: { id: "ch_1", object: "charge", amount: 5000, amount_refunded: refunded, ...charge },
    });
  const state = () =>
    t.run(async (ctx) => ({
      members: await ctx.db.query("userChallenges").collect(),
      payments: await ctx.db.query("paymentRecords").collect(),
    }));

  it("marks a member paid and records the amount they gave", async () => {
    await configure();
    await startCheckout();
    expect((await send("checkout.session.completed")).status).toBe(200);
    expect((await send("checkout.session.completed")).status).toBe(200);
    const { members, payments } = await state();
    expect(members).toMatchObject([{ paymentStatus: "paid", paymentReference: "pi_1" }]);
    expect(payments).toMatchObject([{ status: "completed", amountInCents: 5000 }]);
  });

  it("recovers a payment whose checkout records were never saved", async () => {
    await configure();
    expect((await send("checkout.session.completed")).status).toBe(200);
    const { members, payments } = await state();
    expect(members).toMatchObject([{ userId, paymentStatus: "paid" }]);
    expect(payments[0].userChallengeId).toBe(members[0]._id);
  });

  it.each([
    ["forged signature", {}, { secret: "whsec_wrong" }],
    ["missing secret", { stripeWebhookSecret: undefined }, {}],
  ])("rejects a payment with a %s", async (_name, config, event) => {
    await configure(config);
    await startCheckout();
    expect((await send("checkout.session.completed", event)).status).toBe(400);
    expect((await state()).members).toMatchObject([{ paymentStatus: "pending" }]);
  });

  it("ignores test payments in live mode", async () => {
    await configure();
    await startCheckout();
    expect((await send("checkout.session.completed", { secret: TEST, livemode: false })).status).toBe(200);
    expect((await state()).members).toMatchObject([{ paymentStatus: "pending" }]);
  });

  it("ignores a completed checkout that isn't paid", async () => {
    await configure();
    await startCheckout();
    await send("checkout.session.completed", { session: { payment_status: "unpaid" } });
    expect((await state()).members).toMatchObject([{ paymentStatus: "pending" }]);
  });

  it("returns an expired checkout to unpaid", async () => {
    await configure();
    await startCheckout();
    expect((await send("checkout.session.expired")).status).toBe(200);
    const { members, payments } = await state();
    expect(members).toMatchObject([{ paymentStatus: "unpaid" }]);
    expect(payments).toMatchObject([{ status: "failed", failureReason: "Session expired" }]);
  });

  it("an old checkout expiring doesn't affect a newer one or a paid member", async () => {
    await configure();
    await startCheckout("cs_old");
    await startCheckout();
    await send("checkout.session.expired", { session: { id: "cs_old" } });
    expect((await state()).members).toMatchObject([{ paymentStatus: "pending" }]);
    await send("checkout.session.completed");
    await send("checkout.session.expired");
    expect((await state()).members).toMatchObject([{ paymentStatus: "paid" }]);
  });

  it("a challenge can't settle another challenge's checkout", async () => {
    await configure();
    const other = await createTestChallenge(t, userId as string);
    await createTestPaymentRecord(t, userId as string, other as string, {
      stripeCheckoutSessionId: SESSION, status: "pending",
    });
    expect((await send("checkout.session.completed")).status).toBe(500);
    expect((await state()).payments).toMatchObject([{ status: "pending" }]);
  });

  it("someone who left can rejoin by paying, as a regular member", async () => {
    await configure();
    await createTestParticipation(t, userId as string, challengeId as string, {
      paymentStatus: "unpaid", leftAt: 1, role: "admin",
    });
    await startCheckout();
    await send("checkout.session.completed");
    const [member] = (await state()).members;
    expect(member.leftAt).toBeUndefined();
    expect(member).toMatchObject({ paymentStatus: "paid", role: "member" });
  });

  it("paying doesn't change a current member's role", async () => {
    await configure();
    await createTestParticipation(t, userId as string, challengeId as string, {
      paymentStatus: "unpaid", role: "admin",
    });
    await startCheckout();
    await send("checkout.session.completed");
    expect((await state()).members).toMatchObject([{ paymentStatus: "paid", role: "admin" }]);
  });

  it("starting another checkout doesn't un-pay a member", async () => {
    await createTestParticipation(t, userId as string, challengeId as string);
    await startCheckout();
    expect((await state()).members).toMatchObject([{ paymentStatus: "paid" }]);
  });

  describe("refunds", () => {
    const asOwner = () => t.withIdentity({ subject: "owner", email: "owner@example.com" });
    const pay = async () => {
      await configure();
      await startCheckout();
      await send("checkout.session.completed");
    };

    it("a full refund is recorded and the member stays in, still paid", async () => {
      await pay();
      const [before] = (await state()).members;
      expect((await refund(5000)).status).toBe(200);
      const { members, payments } = await state();
      expect(members).toEqual([before]);
      expect(payments).toMatchObject([{ status: "completed", refundedAmountInCents: 5000 }]);

      const stats = await asOwner().query(api.queries.paymentConfig.getPaymentStats, { challengeId });
      expect(stats).toMatchObject({ totalRevenueInCents: 0, totalRefundedInCents: 5000 });
      const people = await asOwner().query(api.queries.challenges.getParticipants, { challengeId });
      expect(people).toMatchObject([
        { paymentStatus: "paid", refund: { amountInCents: 5000, refundedAmountInCents: 5000 } },
      ]);
      expect(refundLabel(people[0].refund!)).toBe("Refunded $50");
      const checkout = await t.query(internal.queries.paymentConfigInternal.getCheckoutData, {
        email: "member@example.com", challengeId,
      });
      expect(checkout.error).toContain("Already paid");
    });

    it("keeps the latest total across partial, repeated and late events", async () => {
      await pay();
      await refund(1000);
      const [first] = (await state()).payments;
      expect(refundLabel(first)).toBe("Partly refunded $10");
      await refund(3000);
      await refund(3000);
      await refund(1000);
      expect((await state()).payments).toMatchObject([{ refundedAmountInCents: 3000 }]);
      const stats = await asOwner().query(api.queries.paymentConfig.getPaymentStats, { challengeId });
      expect(stats?.totalRevenueInCents).toBe(2000);
    });

    it("a repeated payment event doesn't undo a refund", async () => {
      await pay();
      await refund(5000);
      await send("checkout.session.completed");
      expect((await state()).payments).toMatchObject([{ refundedAmountInCents: 5000 }]);
    });

    it("asks for a retry when the refund arrives before the payment", async () => {
      await configure();
      await startCheckout();
      expect((await refund(5000)).status).toBe(500);
      await send("checkout.session.completed");
      expect((await refund(5000)).status).toBe(200);
      expect((await state()).payments).toMatchObject([{ refundedAmountInCents: 5000 }]);
    });

    it("matches older payments by their saved reference and corrects the amount", async () => {
      await configure();
      await createTestPaymentRecord(t, userId as string, challengeId as string, {
        status: "completed", stripePaymentIntentId: "pi_1", amountInCents: 3000,
      });
      expect((await refund(3000, { charge: { metadata: {} } })).status).toBe(200);
      expect((await state()).payments).toMatchObject([
        { amountInCents: 5000, refundedAmountInCents: 3000 },
      ]);
    });

    it("ignores refunds that aren't for a challenge", async () => {
      await pay();
      const charge = { metadata: {}, payment_intent: "pi_other" };
      expect((await refund(5000, { charge })).status).toBe(200);
      expect((await refund(5000, { charge: { ...charge, payment_intent: null } })).status).toBe(200);
      expect((await state()).payments[0].refundedAmountInCents).toBeUndefined();
    });

    it.each([{}, { charge: { metadata: {} } }])("rejects a forged refund", async (event) => {
      await pay();
      expect((await refund(5000, { ...event, secret: "whsec_wrong" })).status).toBe(400);
      expect((await state()).payments[0].refundedAmountInCents).toBeUndefined();
    });

    it("one challenge's secret can't refund another challenge's payment", async () => {
      await pay();
      const other = await createTestChallenge(t, userId as string);
      await createTestPaymentConfig(t, other as string, {
        testMode: false, stripeWebhookSecret: encryptKey("whsec_other"),
      });
      const secret = "whsec_other";
      const claimed = { metadata: { challengeId: other } };
      expect((await refund(5000, { secret, charge: claimed })).status).toBe(500);
      expect((await refund(5000, { secret })).status).toBe(400);
      expect((await refund(5000, { secret, charge: { metadata: {} } })).status).toBe(400);
      expect((await state()).payments[0].refundedAmountInCents).toBeUndefined();
    });

    it("a checkout without a challenge can't borrow one from a saved payment", async () => {
      await pay();
      const other = await createTestChallenge(t, userId as string);
      await createTestPaymentRecord(t, userId as string, other as string, {
        stripeCheckoutSessionId: "cs_other",
      });
      await send("checkout.session.completed", { session: { id: "cs_other", metadata: {} } });
      expect((await state()).payments[1].status).toBe("pending");
    });

    it("ignores test refunds in live mode", async () => {
      await pay();
      expect((await refund(5000, { secret: TEST, livemode: false })).status).toBe(200);
      expect((await state()).payments[0].refundedAmountInCents).toBeUndefined();
    });
  });

  it("only admins can read payments and settings", async () => {
    await configure();
    await startCheckout();
    const read = (email?: string) => {
      const client = email ? t.withIdentity({ subject: email, email }) : t;
      return Promise.all([
        client.query(api.queries.paymentConfig.getPaymentConfig, { challengeId }),
        client.query(api.queries.paymentConfig.listPayments, { challengeId }),
        client.query(api.queries.paymentConfig.getPaymentStats, { challengeId }),
      ]);
    };
    expect(await read()).toEqual([null, null, null]);
    expect(await read("member@example.com")).toEqual([null, null, null]);
    const [config, payments, stats] = await read("owner@example.com");
    expect(config?.priceInCents).toBe(3000);
    expect(payments).toHaveLength(1);
    expect(stats?.pendingCount).toBe(1);
  });

  it("requires the webhook secret before taking payments", async () => {
    const admin = t.withIdentity({ subject: "owner", email: "owner@example.com" });
    const base = { challengeId, testMode: false, priceInCents: 3000, stripeSecretKey: "sk_live_x" };
    await expect(
      admin.mutation(api.mutations.paymentConfig.savePaymentConfig, base),
    ).rejects.toThrow("live webhook secret");
    await admin.mutation(api.mutations.paymentConfig.savePaymentConfig, {
      ...base, stripeWebhookSecret: LIVE,
    });
  });
});
