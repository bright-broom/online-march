"use server";
import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { inquiryCopy, inquiryTopics } from "@/config/inquiry";
import { db } from "@/db";
import { inquiries } from "@/db/schema";
import { inquiryCloseSchema, inquirySchema } from "@/lib/validators/inquiry";
import { assertRole } from "@/server/auth/guards";
import { getSessionUser } from "@/server/auth/session";
import { recordAudit } from "@/server/services/audit";
import { submitInquiry } from "@/server/services/inquiries";
import { ActionError, formToObject, parseInput, runAction, type ActionResult } from "./_utils";

/** 送信元の IP（回数制限用）。Cloudflare では cf-connecting-ip、それ以外は x-forwarded-for の先頭 */
async function clientIp() {
  const h = await headers();
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

/** お問い合わせ・運営への報告・開示請求（ログインしていなくても送れる。取引DPF法） */
export async function sendInquiry(_prev: unknown, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const data = parseInput(inquirySchema, formToObject(formData));
    const user = await getSessionUser();
    await submitInquiry(data, { userId: user?.id ?? null, ip: await clientIp() });
  }, inquiryCopy.sent);
}

/** 運営: 対応済みにする・未対応に戻す（メモつき） */
export async function setInquiryClosed(input: { id: string; closed: boolean; note?: string }): Promise<ActionResult> {
  return runAction(async () => {
    const me = await assertRole("admin");
    const data = parseInput(inquiryCloseSchema, input);
    const [row] = await db
      .update(inquiries)
      .set({
        status: data.closed ? "closed" : "open",
        closedAt: data.closed ? new Date() : null,
        closedBy: data.closed ? me.id : null,
        ...(data.note !== undefined ? { note: data.note } : {}),
      })
      .where(eq(inquiries.id, data.id))
      .returning({ id: inquiries.id, topic: inquiries.topic });
    if (!row) throw new ActionError("お問い合わせが見つかりません");
    await recordAudit(me, {
      action: "inquiry.close",
      target: { type: "inquiry", id: row.id },
      summary: `${inquiryTopics[row.topic].label}を${data.closed ? "対応済みに" : "未対応に戻す"}`,
      detail: { closed: data.closed },
    });
    refresh();
  }, input.closed ? "対応済みにしました" : "未対応に戻しました");
}
