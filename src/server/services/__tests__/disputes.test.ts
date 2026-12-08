import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

/**
 * チャージバック（Phase 5 ⑦, docs/LAUNCH_PLAN.md）: charge.dispute.* が届いたら運営に通知し、
 * 負けたらその注文の生産者ごとの負担を作って、次の月次精算で差し引く。同じ通知が何度届いても1回だけ。
 */
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), updateTag: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn(), redirect: vi.fn() }));
vi.mock("@/server/services/email", () => ({ sendEmail: vi.fn() }));

const { db } = await import("@/db/client");
const s = await import("@/db/schema");
const { createOrder, markOrderPaid, transitionFarmOrder } = await import("../orders");
const { allocateDispute, closeDispute, recordDispute } = await import("../disputes");
const { runJob } = await import("@/server/jobs");
const { disputeCopy } = await import("@/config/payments");

const address = { recipientName: "異議 テスト", postalCode: "6560000", prefecture: "兵庫県", city: "南あわじ市", line1: "1", phone: "0799000000" };
const variantOf = async (slug: string) => (await db.query.products.findFirst({ where: eq(s.products.slug, slug), with: { variants: true } }))!.variants[0];
let seq = 0;

async function stripeOrder(slugs: string[], quantity = 1) {
  const me = (await db.query.user.findFirst({ where: eq(s.user.email, "customer@demo.awaji") }))!;
  const lines = await Promise.all(
    slugs.map(async (slug) => {
      const v = await variantOf(slug);
      await db.update(s.productVariants).set({ stock: 100 }).where(eq(s.productVariants.id, v.id));
      return { variantId: v.id, quantity };
    }),
  );
  const { order } = await createOrder({ userId: me.id, email: me.email, lines, address, paymentProvider: "demo", now: new Date() });
  await markOrderPaid(order.id, { now: new Date() });
  const pi = `pi_dispute_${Date.now()}_${seq++}`;
  await db.update(s.orders).set({ stripePaymentIntentId: pi }).where(eq(s.orders.id, order.id));
  const fos = await db.select().from(s.farmOrders).where(eq(s.farmOrders.orderId, order.id));
  return { order, pi, fos };
}
const dispute = (pi: string, amount: number, status = "needs_response") => ({
  id: `dp_${pi}`, paymentIntentId: pi, amount, reason: "fraudulent", status, evidenceDueBy: new Date(Date.now() + 7 * 86_400_000),
});
const deductionsOf = (stripeDisputeId: string) =>
  db.select({ d: s.disputeDeductions }).from(s.disputeDeductions).innerJoin(s.paymentDisputes, eq(s.paymentDisputes.id, s.disputeDeductions.disputeId)).where(eq(s.paymentDisputes.stripeDisputeId, stripeDisputeId)).then((r) => r.map((x) => x.d));
const notificationsTitled = (title: string) => db.select().from(s.notifications).where(eq(s.notifications.title, title));

describe("負担の割り振り", () => {
  it("上限（振込額）の比で按分し、合計はちょうど負けた額。上限は超えない", () => {
    const r = allocateDispute(1000, [{ id: "a", cap: 2000 }, { id: "b", cap: 1000 }]);
    expect(r.reduce((a, x) => a + x.amount, 0)).toBe(1000);
    expect(r.find((x) => x.id === "a")!.amount).toBe(667);
    expect(allocateDispute(5000, [{ id: "a", cap: 1200 }, { id: "b", cap: 800 }])).toEqual([{ id: "a", amount: 1200 }, { id: "b", amount: 800 }]);
    expect(allocateDispute(500, [{ id: "a", cap: 0 }])).toEqual([]);
  });
});

describe("チャージバックの通知と記録", () => {
  it("届いたら運営に通知する。同じ異議が何度届いても記録と通知は1回", async () => {
    const { pi, order } = await stripeOrder(["matsuho-momiji3"]);
    const before = (await notificationsTitled(disputeCopy.openedTitle)).length;
    await recordDispute(dispute(pi, 1000));
    await recordDispute({ ...dispute(pi, 1000), status: "under_review" });
    const rows = await db.select().from(s.paymentDisputes).where(eq(s.paymentDisputes.orderId, order.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("under_review");
    const admins = await db.select().from(s.user).where(eq(s.user.role, "admin"));
    expect((await notificationsTitled(disputeCopy.openedTitle)).length - before).toBe(admins.length);
  });

  it("このサービスの注文でない決済の異議は無視する", async () => {
    expect(await recordDispute(dispute("pi_unknown_elsewhere", 1000))).toBeNull();
  });

  it("勝ったら差し引かない", async () => {
    const { pi } = await stripeOrder(["matsuho-momiji3"]);
    await recordDispute(dispute(pi, 1000));
    await closeDispute(dispute(pi, 1000, "won"));
    expect(await deductionsOf(`dp_${pi}`)).toHaveLength(0);
  });

  it("負けたら生産者ごとの負担を作り、生産者に知らせる。閉じる通知が2回届いても負担は1回", async () => {
    const { pi, fos } = await stripeOrder(["matsuho-momiji3", "shichi-shojo-aka"]);
    expect(new Set(fos.map((f) => f.farmId)).size).toBe(2);
    const total = fos.reduce((a, f) => a + f.payoutAmount, 0);
    await closeDispute(dispute(pi, 1500, "lost")); // created を取りこぼしても closed から記録する
    await closeDispute(dispute(pi, 1500, "lost"));
    const ds = await deductionsOf(`dp_${pi}`);
    expect(ds).toHaveLength(2);
    expect(ds.reduce((a, d) => a + d.amount, 0)).toBe(Math.min(1500, total));
    for (const d of ds) expect(d.amount).toBeLessThanOrEqual(fos.find((f) => f.id === d.farmOrderId)!.payoutAmount);
    const owners = await db.select({ ownerId: s.farms.ownerId }).from(s.farms).where(eq(s.farms.id, fos[0].farmId));
    const farmNotes = await db.select().from(s.notifications).where(and(eq(s.notifications.userId, owners[0].ownerId), eq(s.notifications.title, disputeCopy.lostTitle)));
    expect(farmNotes.length).toBeGreaterThanOrEqual(1);
  });
});

describe("精算での差し引き", () => {
  it("負けた分は次の精算で差し引かれ、支払通知書の額に入る。次の月にまた引かれない", async () => {
    const monthsAhead = (n: number) => {
      const d = new Date();
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)).toISOString().slice(0, 7);
    };
    const at = (ym: string, day: number) => new Date(`${ym}-${String(day).padStart(2, "0")}T10:00:00+09:00`);
    // 精算が最低振込額を超えるように、届け済みの大きめの注文を用意する
    const { fos: [big] } = await stripeOrder(["awa-tsurigoya-tarzan"], 5);
    await transitionFarmOrder(big.id, "shipped", { source: "farmer", now: new Date(), trackingNumber: "412377777777" });
    await transitionFarmOrder(big.id, "delivered", { source: "cron", now: new Date() });
    const { pi } = await stripeOrder(["awa-tsurigoya-tarzan"]);
    await closeDispute(dispute(pi, 800, "lost"));
    const [d] = await deductionsOf(`dp_${pi}`);
    expect(d.amount).toBe(800);

    expect((await runJob("close-payouts", "manual", at(monthsAhead(1), 2))).ok).toBe(true);
    const settled = (await db.query.disputeDeductions.findFirst({ where: eq(s.disputeDeductions.id, d.id) }))!;
    expect(settled.payoutId).not.toBeNull();
    const p = (await db.query.payouts.findFirst({ where: eq(s.payouts.id, settled.payoutId!) }))!;
    expect(p.farmId).toBe(d.farmId);
    expect(p.disputeAdjustment).toBe(800);
    expect(p.amount).toBe(p.grossSales + p.shippingFees - p.commission - p.refundAdjustment - p.disputeAdjustment);

    expect((await runJob("close-payouts", "manual", at(monthsAhead(2), 2))).ok).toBe(true);
    // 精算での差し引きの合計は、この農園の負担の合計とちょうど同じ（2回目の締めでまた引かれていない）
    const allPayouts = await db.select().from(s.payouts).where(eq(s.payouts.farmId, d.farmId));
    const allDeductions = await db.select().from(s.disputeDeductions).where(eq(s.disputeDeductions.farmId, d.farmId));
    expect(allPayouts.reduce((a, q) => a + q.disputeAdjustment, 0)).toBe(allDeductions.reduce((a, q) => a + q.amount, 0));
  });
});
