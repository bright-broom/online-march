import "server-only";
import { and, eq } from "drizzle-orm";
import { inquiryCopy, inquiryTopics } from "@/config/inquiry";
import { routes } from "@/config/nav";
import { rateLimits } from "@/config/rate-limits";
import { db } from "@/db";
import { farms, inquiries, products, type InquiryTopic } from "@/db/schema";
import { ActionError } from "@/server/actions/_utils";
import { alertAdmins } from "./ops-alerts";
import { consumeRateLimit } from "./rate-limit";

export type InquiryInput = {
  topic: InquiryTopic;
  name: string;
  email: string;
  body: string;
  farmSlug?: string;
  productSlug?: string;
};

/**
 * お問い合わせ・運営への報告・開示請求を受け付ける（取引DPF法）。ログインしていなくても送れるので、
 * 送信元（IP）とメールアドレスの両方で回数を数える。対象の商品・農園は公開中のものだけ紐づける。
 */
export async function submitInquiry(input: InquiryInput, ctx: { userId: string | null; ip: string }) {
  const okIp = await consumeRateLimit("inquiry", `ip:${ctx.ip}`);
  const okEmail = await consumeRateLimit("inquiry", `email:${input.email.toLowerCase()}`);
  if (!okIp || !okEmail) throw new ActionError(rateLimits.inquiry.message);

  const target = inquiryTopics[input.topic].target;
  let farmId: string | null = null;
  let productId: string | null = null;
  if (input.productSlug) {
    const [p] = await db
      .select({ id: products.id, farmId: products.farmId })
      .from(products)
      .innerJoin(farms, eq(farms.id, products.farmId))
      .where(and(eq(products.slug, input.productSlug), eq(farms.status, "active")))
      .limit(1);
    productId = p?.id ?? null;
    farmId = p?.farmId ?? null;
  }
  if (input.farmSlug && !farmId) {
    const [f] = await db.select({ id: farms.id }).from(farms).where(and(eq(farms.slug, input.farmSlug), eq(farms.status, "active"))).limit(1);
    farmId = f?.id ?? null;
  }
  if (target === "product" && !productId) throw new ActionError("対象の商品が見つかりません。商品ページの「運営に報告」から送ってください");
  if (target === "farm" && !farmId) throw new ActionError("対象の生産者が見つかりません。生産者のページから送ってください");

  const [row] = await db
    .insert(inquiries)
    .values({ topic: input.topic, name: input.name, email: input.email, body: input.body, userId: ctx.userId, farmId, productId })
    .returning({ id: inquiries.id });
  // 本文は通知に載せない（個人情報を含みうる）。運営は一覧で読む
  await alertAdmins({ title: inquiryCopy.adminAlertTitle, body: inquiryTopics[input.topic].label, href: routes.admin.inquiries, quietHours: 0, email: true, maxPerHour: 10 });
  return row.id;
}
