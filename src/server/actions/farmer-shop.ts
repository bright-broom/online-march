"use server";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { refresh, updateTag } from "next/cache";
import { shippingPolicy } from "@/config/shipping";
import { db } from "@/db";
import { farms } from "@/db/schema";
import { tags } from "@/lib/cache-tags";
import { addDays, toYmd } from "@/lib/dates";
import { features } from "@/lib/env";
import { farmPauseSchema, farmSellerInfoSchema, shippingSettingsSchema, shopFormSchema, farmInvoiceNumberSchema } from "@/lib/validators/farmer";
import { bankAccountSchema } from "@/lib/validators/bank-account";
import { assertFarm } from "@/server/auth/guards";
import { saveBankAccount } from "@/server/services/bank-account";
import { ActionError, formToObject, parseInput, runAction, type ActionResult } from "./_utils";

/** ショップページ編集 (public farm profile). */
export async function saveShop(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { farm } = await assertFarm("shop");
    const data = parseInput(shopFormSchema, formToObject(formData));
    await db.update(farms).set(data).where(eq(farms.id, farm.id));
    updateTag(tags.farm(farm.id));
    updateTag(tags.farms);
    refresh();
  }, "ショップページを更新しました");
}

/**
 * 振込先口座（#20）。Stripe を使わない農家に運営が銀行振込するための口座。自分の農園の分だけ登録・変更できる。
 * 口座番号は暗号化して保存し、戻り値にも含めない。
 */
export async function saveFarmBankAccount(_prev: unknown, formData: FormData): Promise<ActionResult<{ last4: string }>> {
  return runAction(async () => {
    const { farm } = await assertFarm("money");
    const data = parseInput(bankAccountSchema, formToObject(formData));
    await saveBankAccount(farm.id, data);
    refresh();
    return { last4: data.accountNumber.slice(-4) };
  }, "振込先口座を保存しました");
}

/** 生産者の適格請求書発行事業者の登録番号（#10, 任意）。税の情報なのでオーナーだけ（"money"）。空にすると消える */
export async function saveFarmInvoiceNumber(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { farm } = await assertFarm("money");
    const { invoiceRegistrationNumber } = parseInput(farmInvoiceNumberSchema, formToObject(formData));
    await db.update(farms).set({ invoiceRegistrationNumber: invoiceRegistrationNumber || null }).where(eq(farms.id, farm.id));
    refresh();
  }, "登録番号を保存しました");
}

/**
 * 販売者情報（特定商取引法の表記。生産者が売主）。表記はお客さまの公開ページに出るので、農園の公開情報と同じ権限（"shop"）。
 * 住所・電話はショップページの値を使う（ここでは「載せるか、請求により開示か」だけを選ぶ）。
 */
export async function saveFarmSellerInfo(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { farm } = await assertFarm("shop");
    const data = parseInput(farmSellerInfoSchema, formToObject(formData));
    await db.update(farms).set(data).where(eq(farms.id, farm.id));
    updateTag(tags.farm(farm.id));
    updateTag(tags.farms);
    refresh();
  }, "販売者情報を保存しました");
}

/** 出荷・配送設定. */
export async function saveShippingSettings(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { farm } = await assertFarm("shop");
    const data = parseInput(shippingSettingsSchema, formToObject(formData));
    await db
      .update(farms)
      .set({
        defaultCarrier: data.defaultCarrier,
        leadTimeDays: data.leadTimeDays,
        shipWeekdays: [...new Set(data.shipWeekdays)].sort((a, b) => a - b),
        freeShippingThreshold: data.freeShippingEnabled ? data.freeShippingThreshold : null,
      })
      .where(eq(farms.id, farm.id));
    // shipping settings affect product pages (送料・お届け日の目安)
    updateTag(tags.farm(farm.id));
    updateTag(tags.farmProducts(farm.id));
    refresh();
  }, "出荷・配送設定を保存しました");
}

/**
 * 受付停止（お休み）の設定・解除。`until` の日まで新規注文を受け付けない。
 * 終了日を必ず持たせるので、農家さんが解除を忘れても翌日から自動で再開する。
 */
export async function setFarmPause(input: { until: string | null }): Promise<ActionResult> {
  return runAction(async () => {
    const { farm } = await assertFarm("shop");
    const { until } = parseInput(farmPauseSchema, input);
    const today = toYmd(new Date());
    if (until && until < today) throw new ActionError("再開日は今日以降を選んでください");
    if (until && until > addDays(today, shippingPolicy.maxPauseDays)) {
      throw new ActionError(`お休みは${shippingPolicy.maxPauseDays}日先までにしてください（長く休む場合は、再開日が近づいたら延ばしてください）`);
    }
    await db.update(farms).set({ pausedUntil: until }).where(eq(farms.id, farm.id));
    // 商品ページ・農園ページの「お休み中」表示に効かせる
    updateTag(tags.farm(farm.id));
    updateTag(tags.farmProducts(farm.id));
    updateTag(tags.farms);
    updateTag(tags.products);
    refresh();
  }, "設定を保存しました");
}

/** Stripe Connect onboarding → redirects to Stripe (only when Stripe is configured). */
export async function startStripeOnboarding(): Promise<ActionResult> {
  const result = await runAction(async () => {
    const { user, farm } = await assertFarm("money");
    if (!features.stripe) throw new ActionError("現在はオンライン振込先登録を利用できません。運営からの銀行振込でお支払いします");
    const { createConnectOnboardingLink } = await import("@/server/services/payments/stripe");
    const link = await createConnectOnboardingLink({
      farmId: farm.id,
      accountId: farm.stripeAccountId,
      onboarded: farm.stripeOnboarded,
      email: user.email,
      farmName: farm.name,
    });
    if (link.accountId !== farm.stripeAccountId) {
      await db.update(farms).set({ stripeAccountId: link.accountId }).where(eq(farms.id, farm.id));
    }
    return link.url;
  });
  if (result.ok) redirect(result.data);
  return result;
}
