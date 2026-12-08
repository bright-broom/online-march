import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { routes } from "@/config/nav";
import { disputeCopy } from "@/config/payments";
import { db } from "@/db";
import { disputeDeductions, farmOrders, farms, orders, paymentDisputes } from "@/db/schema";
import { formatDate, formatYen } from "@/lib/format";
import { notifyMany } from "./notify";
import { alertAdmins } from "./ops-alerts";

/** Stripe の Dispute から使う項目だけ（webhook の event.data.object） */
export type DisputeInput = {
  id: string;
  paymentIntentId: string | null;
  amount: number;
  reason: string;
  status: string;
  evidenceDueBy: Date | null;
};

/**
 * charge.dispute.created / updated: 記録して（同じ異議は1行）、初めて届いたときだけ運営に知らせる。
 * 対応する注文が無ければ何もしない（このサービス以外の決済）。
 */
export async function recordDispute(d: DisputeInput) {
  if (!d.paymentIntentId) return null;
  const order = await db.query.orders.findFirst({ where: eq(orders.stripePaymentIntentId, d.paymentIntentId), columns: { id: true, code: true } });
  if (!order) return null;
  const [inserted] = await db
    .insert(paymentDisputes)
    .values({ orderId: order.id, stripeDisputeId: d.id, amount: d.amount, reason: d.reason, status: d.status, evidenceDueBy: d.evidenceDueBy })
    .onConflictDoNothing({ target: paymentDisputes.stripeDisputeId })
    .returning();
  if (!inserted) {
    await db.update(paymentDisputes).set({ status: d.status, evidenceDueBy: d.evidenceDueBy }).where(and(eq(paymentDisputes.stripeDisputeId, d.id), isNull(paymentDisputes.closedAt)));
    return null;
  }
  await alertAdmins({
    title: disputeCopy.openedTitle,
    body: disputeCopy.openedBody
      .replace("{code}", order.code)
      .replace("{amount}", formatYen(d.amount))
      .replace("{reason}", disputeCopy.reasons[d.reason] ?? d.reason)
      .replace("{due}", d.evidenceDueBy ? formatDate(d.evidenceDueBy) : "期限"),
    href: routes.admin.order(order.id),
    quietHours: 0,
    email: true,
  });
  return inserted;
}

/**
 * 負けた額を出荷単位に割り振る。各出荷の上限は「その出荷の振込額（payoutAmount）から返金分を引いた残り」
 * （生産者が受け取る額より多くは負担させない。返金の相殺と同じ考え方）。上限の比で按分し、端数は大きい順に1円ずつ。
 */
export function allocateDispute(amount: number, targets: { id: string; cap: number }[]) {
  const caps = targets.map((t) => ({ ...t, cap: Math.max(0, t.cap) }));
  const total = caps.reduce((a, t) => a + t.cap, 0);
  const due = Math.min(amount, total);
  if (due <= 0) return [];
  const shares = caps.map((t) => {
    const exact = (due * t.cap) / total;
    return { id: t.id, cap: t.cap, amount: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let rest = due - shares.reduce((a, s) => a + s.amount, 0);
  for (const s of [...shares].sort((a, b) => b.frac - a.frac)) {
    if (rest <= 0) break;
    if (s.amount < s.cap) {
      s.amount++;
      rest--;
    }
  }
  return shares.filter((s) => s.amount > 0).map(({ id, amount }) => ({ id, amount }));
}

/**
 * charge.dispute.closed: 状態を閉じ、負けた（lost）なら生産者ごとの負担を作って次の精算で差し引く。
 * 同じ通知が何度届いても負担は1回だけ（closedAt が null の行だけ閉じる＋ (dispute, farm order) の一意制約）。
 */
export async function closeDispute(d: DisputeInput, now = new Date()) {
  await recordDispute(d); // created を取りこぼしていても記録から始める
  const [closed] = await db
    .update(paymentDisputes)
    .set({ status: d.status, closedAt: now })
    .where(and(eq(paymentDisputes.stripeDisputeId, d.id), isNull(paymentDisputes.closedAt)))
    .returning();
  if (!closed) return { deducted: 0 };
  const order = (await db.query.orders.findFirst({ where: eq(orders.id, closed.orderId), columns: { id: true, code: true } }))!;
  if (d.status !== "lost") {
    if (d.status === "won") await alertAdmins({ title: disputeCopy.wonTitle, body: order.code, href: routes.admin.order(order.id), quietHours: 0 });
    return { deducted: 0 };
  }

  const fos = await db
    .select({ id: farmOrders.id, code: farmOrders.code, farmId: farmOrders.farmId, payoutAmount: farmOrders.payoutAmount, refundAmount: farmOrders.refundAmount, refundedAt: farmOrders.refundedAt, ownerId: farms.ownerId })
    .from(farmOrders)
    .innerJoin(farms, eq(farms.id, farmOrders.farmId))
    .where(eq(farmOrders.orderId, order.id));
  const shares = allocateDispute(
    closed.amount,
    fos.map((f) => ({ id: f.id, cap: f.refundedAt ? f.payoutAmount - Math.min(f.refundAmount ?? f.payoutAmount, f.payoutAmount) : f.payoutAmount })),
  );
  const rows = shares.map((s) => ({ disputeId: closed.id, farmId: fos.find((f) => f.id === s.id)!.farmId, farmOrderId: s.id, amount: s.amount }));
  const inserted = rows.length ? await db.insert(disputeDeductions).values(rows).onConflictDoNothing().returning() : [];

  await alertAdmins({
    title: disputeCopy.lostTitle,
    body: disputeCopy.lostAdminBody.replace("{code}", order.code).replace("{amount}", formatYen(closed.amount)),
    href: routes.admin.order(order.id),
    quietHours: 0,
    email: true,
  });
  await notifyMany(
    inserted.map((r) => {
      const fo = fos.find((f) => f.id === r.farmOrderId)!;
      return { userId: fo.ownerId, type: "payout" as const, title: disputeCopy.lostTitle, body: disputeCopy.lostFarmBody.replace("{code}", fo.code).replace("{amount}", formatYen(r.amount)), href: routes.farmer.payouts };
    }),
  );
  return { deducted: inserted.reduce((a, r) => a + r.amount, 0) };
}
