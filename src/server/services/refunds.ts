import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { routes } from "@/config/nav";
import { db } from "@/db";
import { farmOrders, orders, refunds, shipmentEvents, type FarmOrder, type FarmOrderStatus } from "@/db/schema";
import { tags } from "@/lib/cache-tags";
import { features } from "@/lib/env";
import { formatYen } from "@/lib/format";
import { ActionError } from "@/server/actions/_utils";
import { expireTags } from "@/server/cache";
import { emailTemplates } from "./email/templates";
import { notify } from "./notify";
import { transitionFarmOrder } from "./orders";

export const refundableAmountOf = (fo: FarmOrder) => Math.max(0, fo.subtotal + fo.shippingFee - fo.discount);
export const remainingRefundableOf = (fo: FarmOrder) => Math.max(0, refundableAmountOf(fo) - (fo.refundAmount ?? 0));
/** 全額返金済み、または全額返金の排他確保中か */
export const isRefunded = (fo: FarmOrder) =>
  fo.status === "refunded" ||
  (fo.refundedAt != null && (fo.refundAmount == null || fo.refundAmount >= refundableAmountOf(fo)));

/** Who is refunding, for the timeline and the customer's notice. Authorization is the caller's job. */
export type RefundActor = { source: "admin" | "farmer" | "customer"; actorId?: string | null; note?: string };
const byAdmin: RefundActor = { source: "admin", note: "運営によりキャンセルしました" };

/**
 * Refund a whole order, one farm order, or a partial amount of one farm order.
 * The only place money goes back to a customer: admin refunds, farmer cancellations of paid orders
 * and customer cancellations all come through here, so the double-refund guard, the `refunds` ledger,
 * the refundedAt / refundAmount record (sales CSV, clawback) and the customer's email apply to every one of them.
 *  - `amount` omitted: full refund of the remaining balance of the target(s).
 *    delivered → refunded; paid/preparing → cancelled (stock restored); shipped/unpaid are rejected.
 *  - `amount` specified (requires `farmOrderId`): partial refund up to remaining balance.
 *    If the cumulative refunded amount reaches the full amount, status transitions to refunded/cancelled.
 *  - `onlyStatus`: refund only while the farm order is still in that status, checked in the same update that claims
 *    the row (お客さまの取り消しは「新規受注」の間だけ、依頼の承認は「出荷準備中」の間だけ。#18).
 */
export async function refundOrder(
  data: { orderId: string; farmOrderId?: string; onlyStatus?: FarmOrderStatus; amount?: number; reason?: string },
  actor: RefundActor = byAdmin,
) {
  const order = await db.query.orders.findFirst({
    where: eq(orders.id, data.orderId),
    with: { farmOrders: true },
  });
  if (!order) throw new ActionError("注文が見つかりません");
  if (!order.paidAt) throw new ActionError("未決済の注文は返金できません");
  if (order.status === "refunded") throw new ActionError("この注文は返金済みです");

  if (data.amount != null && !data.farmOrderId) {
    throw new ActionError("一部返金は出荷単位を指定してください");
  }

  const targets = data.farmOrderId
    ? order.farmOrders.filter((f) => f.id === data.farmOrderId)
    : order.farmOrders.filter((f) => !isRefunded(f));
  if (data.farmOrderId && !targets.length) throw new ActionError("対象の出荷単位が見つかりません");
  if (data.farmOrderId && isRefunded(targets[0])) throw new ActionError("この出荷単位は返金済みです");
  if (!targets.length) throw new ActionError("返金できる対象がありません");
  const blocked = targets.find((f) => f.status === "shipped" || f.status === "pending_payment");
  if (blocked) {
    throw new ActionError(
      blocked.status === "shipped"
        ? `${blocked.code} は配送中のため返金できません。配達完了にしてから返金してください`
        : `${blocked.code} は未決済です`,
    );
  }

  const isPartial = data.amount != null && data.farmOrderId != null && data.amount < remainingRefundableOf(targets[0]);
  if (data.amount != null) {
    const remaining = remainingRefundableOf(targets[0]);
    if (!Number.isInteger(data.amount) || data.amount <= 0) {
      throw new ActionError("返金額は1円以上の整数で指定してください");
    }
    if (data.amount > remaining) {
      throw new ActionError(`返金額は残額（${formatYen(remaining)}）以下で指定してください`);
    }
  }

  const amount = data.amount ?? targets.reduce((a, f) => a + remainingRefundableOf(f), 0);
  const viaStripe = order.paymentProvider === "stripe" && Boolean(order.stripePaymentIntentId);
  if (viaStripe && !features.stripe) throw new ActionError("Stripe が未設定のため返金できません。環境変数を確認してください");

  const now = new Date();
  const refundRecordIds = new Map<string, string>();
  for (const fo of targets) refundRecordIds.set(fo.id, randomUUID());

  // 1. 排他確保（Stripe を呼ぶ前に DB 側で枠を押さえる）
  let release: () => Promise<void>;
  if (isPartial) {
    const fo = targets[0];
    const maxCap = refundableAmountOf(fo);
    const [claimed] = await db
      .update(farmOrders)
      .set({
        refundedAt: fo.refundedAt ?? now,
        refundAmount: sql`coalesce(${farmOrders.refundAmount}, 0) + ${amount}`,
      })
      .where(
        and(
          eq(farmOrders.id, fo.id),
          sql`coalesce(${farmOrders.refundAmount}, 0) + ${amount} <= ${maxCap}`,
          data.onlyStatus && eq(farmOrders.status, data.onlyStatus),
        ),
      )
      .returning({ id: farmOrders.id });
    if (!claimed) throw new ActionError("この注文は別の処理で返金されました");
    release = async () => {
      await db
        .update(farmOrders)
        .set({
          refundAmount: sql`nullif(greatest(coalesce(${farmOrders.refundAmount}, 0) - ${amount}, 0), 0)`,
          refundedAt: fo.refundedAt,
        })
        .where(eq(farmOrders.id, fo.id));
    };
  } else {
    const claimed = await db
      .update(farmOrders)
      .set({ refundedAt: now })
      .where(
        and(
          inArray(farmOrders.id, targets.map((f) => f.id)),
          sql`(${farmOrders.refundedAt} is null or (${farmOrders.refundAmount} is not null and ${farmOrders.refundAmount} < greatest(${farmOrders.subtotal} + ${farmOrders.shippingFee} - ${farmOrders.discount}, 0)))`,
          data.onlyStatus && eq(farmOrders.status, data.onlyStatus),
        ),
      )
      .returning({ id: farmOrders.id });
    release = async () => {
      if (!claimed.length) return;
      for (const fo of targets) {
        if (claimed.some((c) => c.id === fo.id)) {
          await db.update(farmOrders).set({ refundedAt: fo.refundedAt }).where(eq(farmOrders.id, fo.id));
        }
      }
    };
    if (claimed.length !== targets.length) {
      await release();
      if (data.onlyStatus && targets.every((f) => !isRefunded(f))) {
        throw new ActionError("注文の状態が変わったため処理できませんでした。画面を再読み込みしてください");
      }
      throw new ActionError("この注文は別の処理で返金されました");
    }
  }

  // 2. Stripe 返金
  let stripeRefundId: string | null = null;
  if (viaStripe) {
    const { refundPayment } = await import("@/server/services/payments/stripe");
    const hasPriorPartial = targets.some((f) => (f.refundAmount ?? 0) > 0);
    const idempotencyKey = isPartial
      ? `farm-order:${targets[0].id}:partial:${refundRecordIds.get(targets[0].id)}`
      : data.farmOrderId
        ? hasPriorPartial
          ? `farm-order:${data.farmOrderId}:rest:${refundRecordIds.get(data.farmOrderId)}`
          : `farm-order:${data.farmOrderId}`
        : `order:${order.id}`;
    const stripeAmount = isPartial ? amount : data.farmOrderId ? amount : undefined;
    try {
      const res = await refundPayment(order.stripePaymentIntentId!, stripeAmount, idempotencyKey);
      stripeRefundId = res?.id ?? null;
    } catch (e) {
      await release(); // nothing moved — let the operator retry
      throw e;
    }
  }

  // 3. ステータス更新・返金履歴（refunds）・タイムライン
  const reasonText = data.reason?.trim() || actor.note || "";
  for (const fo of targets) {
    const thisRefund = isPartial ? amount : remainingRefundableOf(fo);
    const newTotal = (fo.refundAmount ?? 0) + thisRefund;
    const reachesFull = newTotal >= refundableAmountOf(fo);

    if (reachesFull) {
      if (fo.status === "delivered") await transitionFarmOrder(fo.id, "refunded", { source: actor.source, now, actorId: actor.actorId ?? undefined });
      else if (fo.status === "paid" || fo.status === "preparing") {
        await transitionFarmOrder(fo.id, "cancelled", { source: actor.source, now, note: reasonText || byAdmin.note, actorId: actor.actorId ?? undefined });
      }
    }
    if (!isPartial) {
      await db.update(farmOrders).set({ refundAmount: newTotal }).where(eq(farmOrders.id, fo.id));
    }
    await db.insert(refunds).values({
      id: refundRecordIds.get(fo.id)!,
      orderId: order.id,
      farmOrderId: fo.id,
      amount: thisRefund,
      reason: reasonText,
      actorSource: actor.source,
      actorId: actor.actorId ?? null,
      stripeRefundId,
      createdAt: now,
    });
    await db.insert(shipmentEvents).values({
      farmOrderId: fo.id,
      type: "refund",
      message: isPartial
        ? `${formatYen(thisRefund)} を一部返金しました${reasonText ? `（${reasonText}）` : ""}`
        : `${formatYen(thisRefund)} を返金しました`,
      source: actor.source,
      actorId: actor.actorId ?? null,
      occurredAt: now,
    });
  }

  // Order becomes refunded when every farm order has been fully refunded.
  const after = await db.query.farmOrders.findMany({ where: eq(farmOrders.orderId, order.id) });
  if ((!data.farmOrderId && !isPartial) || after.every((f) => isRefunded(f))) {
    await db.update(orders).set({ status: "refunded", cancelledAt: order.cancelledAt ?? now }).where(eq(orders.id, order.id));
  }

  await notify({
    userId: order.userId,
    type: "order",
    title: isPartial ? "一部返金手続きが完了しました" : "返金手続きが完了しました",
    body: `${order.code}｜${formatYen(amount)}`,
    href: routes.mypage.order(order.id),
    email: emailTemplates.refunded({
      to: order.email,
      name: order.shippingAddress.recipientName,
      orderId: order.id,
      code: order.code,
      amount,
      reason: actor.source === "admin" && !data.reason ? null : reasonText || null,
      viaCard: viaStripe,
    }),
  });
  expireTags(tags.analytics, ...targets.map((f) => tags.farmAnalytics(f.farmId)));
  return { amount, demo: !viaStripe, partial: isPartial };
}

/**
 * 生産者によるキャンセル。支払い済みの出荷単位は返金まで行う（以前は在庫を戻すだけで、お客さまは引き落とされたままだった）。
 * 未決済のものは返金せずにキャンセルだけする。在庫は transitionFarmOrder が戻す。
 */
export async function cancelFarmOrderAsFarmer(input: { farmOrderId: string; farmId: string; reason: string; now: Date; actorId?: string }) {
  const fo = await db.query.farmOrders.findFirst({
    where: and(eq(farmOrders.id, input.farmOrderId), eq(farmOrders.farmId, input.farmId)),
    with: { order: true },
  });
  if (!fo) throw new ActionError("注文が見つかりません");
  if (fo.status === "cancelled") throw new ActionError("この注文はキャンセル済みです");
  const note = `生産者によるキャンセル：${input.reason}`;
  if (fo.order.paidAt && !isRefunded(fo) && (fo.status === "paid" || fo.status === "preparing")) {
    const { amount } = await refundOrder(
      { orderId: fo.orderId, farmOrderId: fo.id },
      { source: "farmer", actorId: input.actorId, note },
    );
    return { refunded: amount };
  }
  await transitionFarmOrder(fo.id, "cancelled", { source: "farmer", farmId: input.farmId, now: input.now, note, actorId: input.actorId });
  return { refunded: 0 };
}
