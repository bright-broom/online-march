import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, lt, lte, or } from "drizzle-orm";
import { comparePricePolicy } from "@/config/catalog";
import { disputeCopy } from "@/config/payments";
import { feeConfig } from "@/config/fees";
import { opsConfig } from "@/config/ops";
import { routes } from "@/config/nav";
import { shippingPolicy } from "@/config/shipping";
import { db } from "@/db";
import { disputeDeductions, farmOrders, farms, jobRuns, notifications, orders, payouts, rateLimit, user, verification } from "@/db/schema";
import { tags } from "@/lib/cache-tags";
import { addDays, startOfMonthYmd, toYmd } from "@/lib/dates";
import { expireTags } from "@/server/cache";
import { emailTemplates } from "@/server/services/email/templates";
import { features } from "@/lib/env";
import { sendEmail } from "@/server/services/email";
import { notify } from "@/server/services/notify";
import { expireUnpaidOrder, markOrderPaid } from "@/server/services/orders";
import { alertAdmins } from "@/server/services/ops-alerts";
import { executeDuePayouts } from "@/server/services/payouts";
import { refreshAllDisplayCompareAt } from "@/server/services/price-history";
import { syncDeliveries } from "@/server/services/shipping/delivery";

/**
 * Shipping/finance automation. Each job is idempotent and safe to re-run.
 * Triggered by Cloudflare Cron Triggers (worker.ts → /api/cron/[job], schedules in config/cron.ts) or manually from /admin/automation.
 * See docs/SHIPPING.md §Automation.
 */
type JobResult = Record<string, number | string>;
/**
 * `maxAgeHours`: how long a job may go without a successful run before the operator is alerted.
 * `manualOnly`: 定期実行しない（/admin/automation の「今すぐ実行」だけ）。止まっている警告の対象にしない。
 */
export type Job = {
  label: string;
  description: string;
  schedule: string;
  maxAgeHours: number;
  manualOnly?: boolean;
  run: (now: Date) => Promise<JobResult>;
};

const DAY = 86_400_000;

/** A concurrent close-payouts run claimed these farm orders first (see close-payouts). */
class SettledElsewhere extends Error {}

export const jobs = {
  "cancel-unpaid": {
    label: "未入金注文の自動キャンセル",
    description: `決済が${shippingPolicy.pendingPaymentTtlMinutes}分以内に完了しない注文をキャンセルし在庫を戻します（コンビニ払いの入金待ちは最大${shippingPolicy.asyncPaymentTtlDays}日待機）`,
    schedule: "30分ごと",
    maxAgeHours: 30,
    async run(now) {
      const cutoff = new Date(now.getTime() - shippingPolicy.pendingPaymentTtlMinutes * 60_000);
      const asyncCutoff = now.getTime() - shippingPolicy.asyncPaymentTtlDays * DAY;
      const stale = await db
        .select({ id: orders.id, sessionId: orders.stripeSessionId, createdAt: orders.createdAt })
        .from(orders)
        .where(and(eq(orders.status, "pending_payment"), lt(orders.createdAt, cutoff)));
      let cancelled = 0, recovered = 0, awaiting = 0, failed = 0;
      for (const o of stale) {
        try {
          // Ask Stripe before cancelling: the session may be paid (missed webhook) or awaiting a konbini payment.
          if (features.stripe && o.sessionId) {
            const { cancelPaymentIntent, fetchPaymentDetails, resolveStaleCheckout } = await import("@/server/services/payments/stripe");
            const r = await resolveStaleCheckout(o.sessionId);
            if (r.kind === "paid") {
              const details = r.paymentIntentId ? await fetchPaymentDetails(r.paymentIntentId) : null;
              await markOrderPaid(o.id, { paymentIntentId: r.paymentIntentId, sessionId: o.sessionId, method: details?.method, now });
              recovered++;
              continue;
            }
            if (r.kind === "awaiting_async") {
              if (o.createdAt.getTime() > asyncCutoff) {
                awaiting++;
                continue;
              }
              // Waited long enough for コンビニ払い. Kill the PaymentIntent *before* releasing the stock:
              // a live payment slip could still be paid at the register after we cancelled the order.
              if (r.paymentIntentId) await cancelPaymentIntent(r.paymentIntentId);
            }
          }
          await expireUnpaidOrder(o.id, now);
          cancelled++;
        } catch (e) {
          console.error("[cancel-unpaid]", o.id, e);
          failed++;
        }
      }
      return { cancelled, recovered, awaiting, failed };
    },
  },

  "ship-reminders": {
    label: "出荷期限リマインド",
    description: "出荷期限が明日以前の未発送注文を生産者にメールとアプリ通知でお知らせします（期限を過ぎた注文は発送されるまで毎日）",
    schedule: "毎朝8時",
    maxAgeHours: 30,
    async run(now) {
      const tomorrow = addDays(toYmd(now), 1);
      const due = await db
        .select({ fo: farmOrders, farm: farms, owner: user })
        .from(farmOrders)
        .innerJoin(farms, eq(farms.id, farmOrders.farmId))
        .innerJoin(user, eq(user.id, farms.ownerId))
        .where(
          and(
            inArray(farmOrders.status, ["paid", "preparing"]),
            or(
              // 期限が近い: 1回だけ
              and(lte(farmOrders.shipByDate, tomorrow), isNull(farmOrders.reminderSentAt)),
              // 期限を過ぎた: 発送されるまで毎日1回（前回が今日より前なら）。#21
              and(lt(farmOrders.shipByDate, toYmd(now)), lt(farmOrders.reminderSentAt, new Date(`${toYmd(now)}T00:00:00+09:00`))),
            ),
          ),
        );
      const byFarm = new Map<string, typeof due>();
      for (const d of due) (byFarm.get(d.farm.id) ?? byFarm.set(d.farm.id, []).get(d.farm.id)!).push(d);
      const today = toYmd(now);
      for (const list of byFarm.values()) {
        const { farm, owner } = list[0];
        const overdue = list.filter((d) => (d.fo.shipByDate ?? "") < today).length;
        await notify({
          userId: owner.id, type: "shipping", title: `出荷期限が近い注文が${list.length}件あります`,
          body: overdue ? `うち${overdue}件は期限超過です` : "出荷センターで送り状を発行してください", href: routes.farmer.shipping,
          email: emailTemplates.shipReminder({ to: owner.email, farmName: farm.name, count: list.length, overdue }),
        });
      }
      if (due.length) await db.update(farmOrders).set({ reminderSentAt: now }).where(inArray(farmOrders.id, due.map((d) => d.fo.id)));
      return { farms: byFarm.size, orders: due.length };
    },
  },

  "sync-tracking": {
    label: "配送状況の同期",
    description: `発送済みの荷物の配達状況を確認し、完了を自動反映します（配送業者の API が無いときは、お届け予定日の${shippingPolicy.autoDeliveredAfterEtaDays}日後に自動完了。届けられなかった荷物は止めて知らせます）`,
    schedule: "3時間ごと",
    maxAgeHours: 30,
    async run(now) {
      return syncDeliveries(now);
    },
  },

  "review-requests": {
    label: "レビュー依頼メール",
    description: `配達完了から${shippingPolicy.reviewRequestAfterDays}日後に、お客様へレビューのお願いを送ります`,
    schedule: "毎日10時",
    maxAgeHours: 30,
    async run(now) {
      const cutoff = new Date(now.getTime() - shippingPolicy.reviewRequestAfterDays * DAY);
      const due = await db.query.farmOrders.findMany({
        where: and(eq(farmOrders.status, "delivered"), isNull(farmOrders.reviewRequestedAt), lt(farmOrders.deliveredAt, cutoff)),
        with: { order: true, farm: true, items: { with: { product: true } } },
        limit: 200,
      });
      for (const fo of due) {
        const item = fo.items.find((i) => i.product);
        if (item?.product) {
          await sendEmail(emailTemplates.reviewRequest({ to: fo.order.email, name: fo.order.shippingAddress.recipientName, farmName: fo.farm.name, productName: item.productName, productSlug: item.product.slug }));
        }
      }
      if (due.length) await db.update(farmOrders).set({ reviewRequestedAt: now }).where(inArray(farmOrders.id, due.map((d) => d.id)));
      return { sent: due.length };
    },
  },

  "compare-prices": {
    label: "通常価格の表示の見直し",
    description: `「通常価格」の打ち消し表示を販売の記録から見直します（値下げが${comparePricePolicy.maxSaleDays / 7}週間を超えたら表示をやめる。#11）`,
    // 二重価格を使わない間（config/catalog.ts）は定期実行から外し、手動だけにする（止まっている警告の対象にもしない）
    schedule: comparePricePolicy.enabled ? "毎日 早朝" : "手動のみ",
    maxAgeHours: comparePricePolicy.enabled ? 30 : 0,
    manualOnly: !comparePricePolicy.enabled,
    async run(now) {
      const changed = await refreshAllDisplayCompareAt(now);
      if (changed.length) expireTags(tags.products, ...changed.map((id) => tags.product(id)));
      return { updated: changed.length };
    },
  },

  "backup-db": {
    label: "データベースのバックアップ",
    description: `全テーブルを JSON に書き出し、非公開の Blob ストアへ保存します（${opsConfig.backup.keepDays}日より古い分は削除）`,
    schedule: "毎日 深夜",
    maxAgeHours: 30,
    async run(now): Promise<JobResult> {
      const { runBackup, backupDeps } = await import("@/server/services/backup");
      const r = await runBackup(now, await backupDeps());
      if ("skipped" in r) return { skipped: r.skipped };
      return { tables: r.tables, rows: r.rows, bytes: r.bytes, deleted: r.deleted, verified: r.verified };
    },
  },

  "close-payouts": {
    label: "月次精算・振込",
    description: `前月までに配達完了した売上を締めて精算を作成し、振込予定日（毎月${feeConfig.payout.payoutDay}日）に Stripe Connect で送金します`,
    schedule: "毎日 深夜（締めは月初・送金は振込予定日以降）",
    maxAgeHours: 30,
    async run(now) {
      const monthStart = startOfMonthYmd(now);
      const payoutDay = `${monthStart.slice(0, 8)}${String(feeConfig.payout.payoutDay).padStart(2, "0")}`;
      const periodEnd = addDays(monthStart, -1);
      // Every farm, not only active ones: a suspended farm still ships its open orders and is owed for them, and its
      // refund clawbacks must be deducted too (#14). Farms with nothing to settle are skipped below.
      const allFarms = await db.select().from(farms);
      let created = 0;
      for (const farm of allFarms) {
        const cutoff = new Date(`${monthStart}T00:00:00+09:00`);
        const rows = await db
          .select()
          .from(farmOrders)
          .where(and(eq(farmOrders.farmId, farm.id), eq(farmOrders.status, "delivered"), isNull(farmOrders.payoutId), lt(farmOrders.deliveredAt, cutoff)));
        // refunds of farm orders that were already settled in an earlier payout → claw back now
        const clawbacks = await db
          .select()
          .from(farmOrders)
          .where(and(eq(farmOrders.farmId, farm.id), isNotNull(farmOrders.payoutId), isNotNull(farmOrders.refundedAt), isNull(farmOrders.clawbackPayoutId), lt(farmOrders.refundedAt, cutoff)));
        // 負けたチャージバックの、この農園の負担（Phase 5 ⑦, services/disputes.ts）。まだ差し引いていない分を全部
        const deductions = await db
          .select()
          .from(disputeDeductions)
          .where(and(eq(disputeDeductions.farmId, farm.id), isNull(disputeDeductions.payoutId), lt(disputeDeductions.createdAt, cutoff)));
        if (!rows.length && !clawbacks.length && !deductions.length) continue;
        const gross = rows.reduce((a, r) => a + r.subtotal, 0);
        const ship = rows.reduce((a, r) => a + r.shippingFee, 0);
        const commission = rows.reduce((a, r) => a + r.commissionAmount, 0);
        const refundAdjustment = clawbacks.reduce((a, r) => a + Math.min(r.refundAmount ?? r.payoutAmount, r.payoutAmount), 0);
        const disputeAdjustment = deductions.reduce((a, r) => a + r.amount, 0);
        const amount = gross + ship - commission - refundAdjustment - disputeAdjustment;
        // below minimum (or negative after clawbacks) → everything carries over to next month
        if (amount < feeConfig.payout.minimumAmount && feeConfig.payout.carryOver) continue;
        const starts = [...rows.map((r) => toYmd(r.deliveredAt!)), ...clawbacks.map((r) => toYmd(r.refundedAt!)), ...deductions.map((r) => toYmd(r.createdAt))].sort();
        const periodStart = starts[0].slice(0, 8) + "01";
        // Overlapping runs (a re-delivered cron + 今すぐ実行) read the same unsettled orders. Claim them only while still
        // unclaimed, in the payout's transaction: the run that loses the race rolls back instead of leaving a second
        // payout for the same orders, which would be transferred twice.
        const p = await db
          .transaction(async (tx) => {
            const [inserted] = await tx
              .insert(payouts)
              .values({ farmId: farm.id, periodStart, periodEnd, grossSales: gross, shippingFees: ship, commission, refundAdjustment, disputeAdjustment, amount, orderCount: rows.length, scheduledFor: payoutDay })
              .returning();
            const claimed = rows.length
              ? await tx.update(farmOrders).set({ payoutId: inserted.id }).where(and(inArray(farmOrders.id, rows.map((r) => r.id)), isNull(farmOrders.payoutId))).returning({ id: farmOrders.id })
              : [];
            const clawed = clawbacks.length
              ? await tx.update(farmOrders).set({ clawbackPayoutId: inserted.id }).where(and(inArray(farmOrders.id, clawbacks.map((r) => r.id)), isNull(farmOrders.clawbackPayoutId))).returning({ id: farmOrders.id })
              : [];
            const deducted = deductions.length
              ? await tx.update(disputeDeductions).set({ payoutId: inserted.id }).where(and(inArray(disputeDeductions.id, deductions.map((r) => r.id)), isNull(disputeDeductions.payoutId))).returning({ id: disputeDeductions.id })
              : [];
            if (claimed.length !== rows.length || clawed.length !== clawbacks.length || deducted.length !== deductions.length) throw new SettledElsewhere();
            return inserted;
          })
          .catch((e) => {
            if (e instanceof SettledElsewhere) return null;
            throw e;
          });
        if (!p) continue; // the other run settled this farm
        const owner = await db.query.user.findFirst({ where: eq(user.id, farm.ownerId) });
        await notify({
          userId: farm.ownerId, type: "payout", title: "売上精算が確定しました",
          body: `${periodEnd.slice(0, 7)}分${refundAdjustment ? `（返金調整 −${refundAdjustment.toLocaleString()}円を含む）` : ""}${disputeAdjustment ? `（${disputeCopy.statementLabel} −${disputeAdjustment.toLocaleString()}円を含む）` : ""}`, href: routes.farmer.payouts,
          email: owner ? emailTemplates.payoutScheduled({ to: owner.email, farmName: farm.name, amount, scheduledFor: payoutDay, period: periodEnd.slice(0, 7) }) : undefined,
        });
        created++;
      }
      // execute transfers that are due (runs daily, so the payout day is honoured and failed transfers retry)
      const stripe = features.stripe ? await import("@/server/services/payments/stripe") : null;
      const { transferred, awaitingManual, failures, unfunded } = await executeDuePayouts(
        now,
        stripe && { isReady: stripe.fetchPayoutReady, availableBalance: stripe.fetchAvailableBalance, transfer: stripe.transferToFarm, findTransfer: stripe.findPayoutTransfer },
      );
      expireTags(tags.analytics);
      // surface problems as a failed run (visible on /admin/automation) after every other farm has been paid
      const problems = [
        unfunded.length ? `残高不足 ${unfunded.length}件: ${unfunded.join(" / ")}` : "",
        failures.length ? `送金失敗 ${failures.length}件: ${failures.join(" / ")}` : "",
      ].filter(Boolean);
      if (problems.length) throw new Error(`${problems.join("・")}（成功 ${transferred}件・精算作成 ${created}件）`);
      return { created, transferred, awaitingManual };
    },
  },

  "cleanup-logs": {
    label: "古いログ・期限切れデータの削除",
    description: `期限切れの認証トークンや、保持期間を過ぎたジョブ履歴（${opsConfig.retention.jobRunsDays}日）・既読通知・レート制限カウンタを削除します`,
    schedule: "毎日 深夜",
    maxAgeHours: 48,
    async run(now) {
      const jobCutoff = new Date(now.getTime() - opsConfig.retention.jobRunsDays * DAY);
      const notifCutoff = new Date(now.getTime() - opsConfig.retention.readNotificationsDays * DAY);
      const rateCutoffMs = now.getTime() - opsConfig.retention.rateLimitDays * DAY;
      const expiredVerifications = await db
        .delete(verification)
        .where(lt(verification.expiresAt, now))
        .returning({ id: verification.id });
      const oldRateLimits = await db
        .delete(rateLimit)
        .where(lt(rateLimit.lastRequest, rateCutoffMs))
        .returning({ id: rateLimit.id });
      const oldJobRuns = await db
        .delete(jobRuns)
        .where(lt(jobRuns.startedAt, jobCutoff))
        .returning({ id: jobRuns.id });
      const oldNotifications = await db
        .delete(notifications)
        .where(and(isNotNull(notifications.readAt), lt(notifications.readAt, notifCutoff)))
        .returning({ id: notifications.id });
      return {
        verifications: expiredVerifications.length,
        rateLimits: oldRateLimits.length,
        jobRuns: oldJobRuns.length,
        notifications: oldNotifications.length,
      };
    },
  },

  "migrate-images": {
    label: "画像を Cloudflare R2 へ移す（1回だけ）",
    description: "旧 Vercel Blob に置いた画像を R2 にコピーし、DB の画像 URL を /uploads/… に書き換えます。何度実行しても同じ結果です",
    schedule: "手動のみ",
    maxAgeHours: 0,
    manualOnly: true,
    async run() {
      const { migrateBlobImages } = await import("@/server/services/image-migration");
      const r = await migrateBlobImages();
      if (r.rowsUpdated) expireTags(tags.products, tags.farms, tags.reviews);
      return r;
    },
  },
} satisfies Record<string, Job>;

export type JobName = keyof typeof jobs;
export const isJobName = (n: string): n is JobName => n in jobs;

/**
 * Alerts when a job has not succeeded within its `maxAgeHours` — a cron that silently stopped (wrong
 * CRON_SECRET, disabled schedule, a deploy that dropped the Cron Triggers) looks exactly like "nothing to do".
 * Runs after every job, so any job that still fires reports on the ones that no longer do.
 */
export async function alertOnStaleJobs(now = new Date()) {
  const lastSuccess = new Map<string, Date>();
  const rows = await db
    .select({ job: jobRuns.job, startedAt: jobRuns.startedAt })
    .from(jobRuns)
    .where(eq(jobRuns.status, "success"))
    .orderBy(desc(jobRuns.startedAt))
    .limit(200);
  for (const r of rows) if (!lastSuccess.has(r.job)) lastSuccess.set(r.job, r.startedAt);
  const stale = (Object.keys(jobs) as JobName[]).filter((name) => {
    if ((jobs[name] as Job).manualOnly) return false;
    const last = lastSuccess.get(name);
    return !last || now.getTime() - last.getTime() > jobs[name].maxAgeHours * 3_600_000;
  });
  if (!stale.length) return [];
  await alertAdmins({
    title: "自動処理が動いていません",
    body: stale.map((n) => `${jobs[n].label}（${lastSuccess.get(n) ? `最終成功 ${toYmd(lastSuccess.get(n)!)}` : "実行記録なし"}）`).join("・"),
    href: routes.admin.automation,
  });
  return stale;
}

/** Run a job and record it in job_runs. */
export async function runJob(name: JobName, trigger: "cron" | "manual", now = new Date()) {
  const startedAt = new Date();
  try {
    const summary = await jobs[name].run(now);
    await db.insert(jobRuns).values({ job: name, status: "success", trigger, summary, startedAt });
    await alertOnStaleJobs(now).catch((e) => console.error("[jobs] stale check failed", e));
    return { ok: true as const, summary };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[job:${name}]`, err);
    await db.insert(jobRuns).values({ job: name, status: "error", trigger, summary: { error: message }, startedAt });
    await alertAdmins({
      title: `自動処理が失敗しました：${jobs[name].label}`,
      body: message.slice(0, 300),
      href: routes.admin.automation,
    }).catch((e) => console.error("[jobs] alert failed", e));
    return { ok: false as const, error: message };
  }
}

