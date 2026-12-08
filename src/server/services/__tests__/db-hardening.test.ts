import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import * as s from "@/db/schema";
import { receiptAmounts } from "@/lib/receipt";
import { jobs } from "@/server/jobs";
import { createOrder, markOrderPaid, transitionFarmOrder } from "../orders";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), updateTag: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn(), refresh: vi.fn() }));
vi.mock("@/server/services/email", () => ({ sendEmail: vi.fn(async () => ({ id: "demo", demo: true })) }));
const refundPayment = vi.fn(async () => ({ id: "re_partial_test" }));
vi.mock("@/server/services/payments/stripe", () => ({ refundPayment }));

const { refundOrder } = await import("../refunds");

const address = {
  recipientName: "検証 太郎",
  postalCode: "6560000",
  prefecture: "兵庫県",
  city: "南あわじ市",
  line1: "市福永1-1",
  phone: "0799000000",
};

describe("DB制約・一部返金台帳・ログ掃除の統合テスト", () => {
  let customerId: string;
  let farm1Id: string;
  let variant1Id: string;
  let product1Id: string;

  beforeAll(async () => {
    const c1 = (await db.query.user.findFirst({ where: eq(s.user.email, "customer@demo.awaji") }))!;
    customerId = c1.id;
    const farm = (await db.query.farms.findFirst({ where: eq(s.farms.status, "active") }))!;
    farm1Id = farm.id;
    const p1 = (await db.query.products.findFirst({
      where: and(eq(s.products.farmId, farm1Id), eq(s.products.status, "active")),
      with: { variants: true },
    }))!;
    product1Id = p1.id;
    variant1Id = p1.variants[0].id;
  });

  it("CHECK制約: 在庫マイナス・不正な評価値（6）をDBレベルで拒否する", async () => {
    await expect(
      db.update(s.productVariants).set({ stock: -1 }).where(eq(s.productVariants.id, variant1Id)),
    ).rejects.toThrow();

    await expect(
      db.insert(s.reviews).values({
        productId: product1Id,
        farmId: farm1Id,
        userId: customerId,
        rating: 6,
        title: "不正",
        body: "範囲外",
      }),
    ).rejects.toThrow();
  });

  it("FK制約: 注文を持つuserの直接削除（RESTRICT）と不正なpayout_idをDBレベルで拒否する", async () => {
    await expect(db.delete(s.user).where(eq(s.user.id, customerId))).rejects.toThrow();

    const fo = (await db.query.farmOrders.findFirst())!;
    await expect(
      db.update(s.farmOrders).set({ payoutId: randomUUID() }).where(eq(s.farmOrders.id, fo.id)),
    ).rejects.toThrow();
  });

  it("部分ユニーク制約: farm_order_idがNULLのレビューでも同一ユーザー・同一商品の重複投稿を防ぐ", async () => {
    const uid = `rev-${randomUUID().slice(0, 8)}`;
    await db.insert(s.user).values({ id: uid, name: "レビュー検証", email: `${uid}@awaji-test.jp`, role: "customer" });

    await db.insert(s.reviews).values({
      productId: product1Id,
      farmId: farm1Id,
      userId: uid,
      farmOrderId: null,
      rating: 5,
      title: "1件目",
      body: "美味しい",
    });

    await expect(
      db.insert(s.reviews).values({
        productId: product1Id,
        farmId: farm1Id,
        userId: uid,
        farmOrderId: null,
        rating: 4,
        title: "2件目",
        body: "重複",
      }),
    ).rejects.toThrow();
  });

  it("一部返金・複数回返金履歴（refunds）を記録し、残額超えの返金を拒否する", async () => {
    const now = new Date();
    const { order } = await createOrder({
      userId: customerId,
      email: "customer@demo.awaji",
      lines: [{ variantId: variant1Id, quantity: 1 }],
      address,
      paymentProvider: "demo",
      now,
    });
    await markOrderPaid(order.id, { now });
    const fo = (await db.query.farmOrders.findFirst({ where: eq(s.farmOrders.orderId, order.id) }))!;
    await transitionFarmOrder(fo.id, "shipped", { source: "farmer", now, trackingNumber: "123456789012" });
    await transitionFarmOrder(fo.id, "delivered", { source: "cron", now });

    // 1回目: 500円だけ一部返金
    const r1 = await refundOrder(
      { orderId: order.id, farmOrderId: fo.id, amount: 500, reason: "一部傷み補償" },
      { source: "admin", note: "一部傷み補償" },
    );
    expect(r1).toEqual({ amount: 500, demo: true, partial: true });

    const after1 = (await db.query.farmOrders.findFirst({ where: eq(s.farmOrders.id, fo.id), with: { refunds: true } }))!;
    expect(after1.status).toBe("delivered");
    expect(after1.refundAmount).toBe(500);
    expect(after1.refunds).toHaveLength(1);
    expect(after1.refunds[0].reason).toBe("一部傷み補償");

    const orderAfter1 = (await db.query.orders.findFirst({ where: eq(s.orders.id, order.id), with: { farmOrders: true } }))!;
    expect(receiptAmounts(orderAfter1)?.received).toBe(order.total - 500);

    // 残額を超える返金は拒否
    const remaining = fo.subtotal + fo.shippingFee - fo.discount - 500;
    await expect(refundOrder({ orderId: order.id, farmOrderId: fo.id, amount: remaining + 1 })).rejects.toThrow();

    // 2回目: 残額をすべて返金 → refunded へ遷移し履歴は2件になる
    const r2 = await refundOrder({ orderId: order.id, farmOrderId: fo.id });
    expect(r2).toEqual({ amount: remaining, demo: true, partial: false });

    const after2 = (await db.query.farmOrders.findFirst({ where: eq(s.farmOrders.id, fo.id), with: { refunds: true } }))!;
    expect(after2.status).toBe("refunded");
    expect(after2.refunds).toHaveLength(2);
  });

  it("cleanup-logs ジョブが古いログ・期限切れデータだけを削除し、新しいデータや未読通知は残す", async () => {
    const now = new Date();
    const oldDate = new Date(now.getTime() - 120 * 86_400_000);
    const futureDate = new Date(now.getTime() + 3_600_000);

    const expiredVerId = `ver-exp-${randomUUID().slice(0, 8)}`;
    const validVerId = `ver-ok-${randomUUID().slice(0, 8)}`;
    await db.insert(s.verification).values([
      { id: expiredVerId, identifier: "a", value: "1", expiresAt: oldDate },
      { id: validVerId, identifier: "b", value: "2", expiresAt: futureDate },
    ]);

    const [oldRead] = await db
      .insert(s.notifications)
      .values({ userId: customerId, type: "system", title: "古い既読", readAt: oldDate })
      .returning({ id: s.notifications.id });
    const [unread] = await db
      .insert(s.notifications)
      .values({ userId: customerId, type: "system", title: "未読", readAt: null })
      .returning({ id: s.notifications.id });

    const res = await jobs["cleanup-logs"].run(now);
    expect(Number(res.verifications)).toBeGreaterThanOrEqual(1);
    expect(Number(res.notifications)).toBeGreaterThanOrEqual(1);

    expect(await db.query.verification.findFirst({ where: eq(s.verification.id, expiredVerId) })).toBeUndefined();
    expect(await db.query.verification.findFirst({ where: eq(s.verification.id, validVerId) })).toBeDefined();
    expect(await db.query.notifications.findFirst({ where: eq(s.notifications.id, oldRead.id) })).toBeUndefined();
    expect(await db.query.notifications.findFirst({ where: eq(s.notifications.id, unread.id) })).toBeDefined();
  });
});
