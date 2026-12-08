import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { inquiryCopy } from "@/config/inquiry";
import { rateLimits } from "@/config/rate-limits";
import { db } from "@/db";
import * as s from "@/db/schema";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), updateTag: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn(), refresh: vi.fn() }));
vi.mock("@/server/services/email", () => ({ sendEmail: vi.fn(async () => ({ id: "demo", demo: true })) }));

const { submitInquiry } = await import("../inquiries");

const base = { name: "検証 花子", body: "到着した玉ねぎが表示より小さかったので確認したいです。" };
const uniqueEmail = () => `inq-${randomUUID()}@example.jp`;
const uniqueIp = () => `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

describe("お問い合わせ・運営への報告・開示請求（取引DPF法）", () => {
  let farmSlug: string;
  let farmId: string;
  let productSlug: string;
  let productId: string;

  beforeAll(async () => {
    const farm = (await db.query.farms.findFirst({ where: eq(s.farms.status, "active") }))!;
    farmSlug = farm.slug;
    farmId = farm.id;
    const p = (await db.query.products.findFirst({ where: and(eq(s.products.farmId, farm.id), eq(s.products.status, "active")) }))!;
    productSlug = p.slug;
    productId = p.id;
  });

  it("商品の報告は商品と生産者に紐づけて保存し、運営に通知する", async () => {
    const id = await submitInquiry({ ...base, topic: "report_product", email: uniqueEmail(), productSlug }, { userId: null, ip: uniqueIp() });
    const row = (await db.query.inquiries.findFirst({ where: eq(s.inquiries.id, id) }))!;
    expect(row).toMatchObject({ topic: "report_product", status: "open", productId, farmId, userId: null });
    const admin = (await db.query.user.findFirst({ where: eq(s.user.role, "admin") }))!;
    const alert = await db.query.notifications.findFirst({ where: and(eq(s.notifications.userId, admin.id), eq(s.notifications.title, inquiryCopy.adminAlertTitle)) });
    expect(alert).toBeTruthy();
    // 本文（個人情報を含みうる）は通知に載せない
    expect(alert!.body).not.toContain(base.body);
  });

  it("開示請求は対象の生産者が必要。見つからない生産者（非公開・存在しない）は受け付けない", async () => {
    const id = await submitInquiry({ ...base, topic: "disclosure_farm", email: uniqueEmail(), farmSlug }, { userId: null, ip: uniqueIp() });
    expect((await db.query.inquiries.findFirst({ where: eq(s.inquiries.id, id) }))!.farmId).toBe(farmId);
    await expect(
      submitInquiry({ ...base, topic: "disclosure_farm", email: uniqueEmail(), farmSlug: "no-such-farm" }, { userId: null, ip: uniqueIp() }),
    ).rejects.toThrow("対象の生産者が見つかりません");
    await expect(submitInquiry({ ...base, topic: "report_product", email: uniqueEmail() }, { userId: null, ip: uniqueIp() })).rejects.toThrow("対象の商品が見つかりません");
  });

  it("同じ送信元から上限を超えて送ると断る（ログインなしで送れるため）", async () => {
    const ip = uniqueIp();
    for (let i = 0; i < rateLimits.inquiry.max; i++) {
      await submitInquiry({ ...base, topic: "general", email: uniqueEmail() }, { userId: null, ip });
    }
    await expect(submitInquiry({ ...base, topic: "general", email: uniqueEmail() }, { userId: null, ip })).rejects.toThrow(rateLimits.inquiry.message);
  });

  it("同じメールアドレスからは、送信元を変えても上限を超えて送れない", async () => {
    const email = uniqueEmail();
    for (let i = 0; i < rateLimits.inquiry.max; i++) {
      await submitInquiry({ ...base, topic: "general", email }, { userId: null, ip: uniqueIp() });
    }
    await expect(submitInquiry({ ...base, topic: "general", email: email.toUpperCase() }, { userId: null, ip: uniqueIp() })).rejects.toThrow(
      rateLimits.inquiry.message,
    );
  });
});
