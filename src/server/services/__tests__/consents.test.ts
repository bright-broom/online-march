import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { withTermsConsent } from "@/lib/consent";

/**
 * 規約への同意の記録（Phase 5 ⑥, docs/LAUNCH_PLAN.md）: どの版に・いつ・どの場面で同意したか。
 * 会員登録・注文ごと・出店申請で残し、規約を変えたら（版が進んだら）次の注文で同意し直してもらう。
 */
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), updateTag: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn(), redirect: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn(), get: vi.fn(), getAll: () => [] }), headers: async () => new Headers() }));
vi.mock("@/server/services/email", () => ({ sendEmail: vi.fn() }));
let currentUser: { id: string; name: string; email: string; image: null; role: "customer"; twoFactorEnabled?: boolean } | null = null;
vi.mock("@/server/auth/session", () => ({ getSessionUser: async () => currentUser }));

const { db } = await import("@/db/client");
const s = await import("@/db/schema");
const { auth } = await import("@/server/auth/auth");
const { placeOrder } = await import("@/server/actions/checkout");
const { submitFarmApplication } = await import("@/server/actions/join");
const { consentStatus } = await import("../consents");
const { legalVersions, consentCopy } = await import("@/config/consent");

const password = "consent-pass-123";
const ip = () => new Headers({ "x-forwarded-for": `10.9.0.${Math.floor(Math.random() * 250)}` });
const consentsOf = (userId: string) => db.select().from(s.termsConsents).where(eq(s.termsConsents.userId, userId));

async function newMember(tag: string) {
  const email = `consent-${tag}-${Date.now()}@awaji-test.jp`;
  await auth.api.signUpEmail({ body: withTermsConsent({ email, password, name: `同意 ${tag}` }), headers: ip() });
  const u = (await db.query.user.findFirst({ where: eq(s.user.email, email) }))!;
  currentUser = { id: u.id, name: u.name, email: u.email, image: null, role: "customer" };
  return u;
}
async function orderInput(agreeTerms?: boolean) {
  const product = (await db.query.products.findFirst({ where: eq(s.products.slug, "awa-tsurigoya-tarzan"), with: { variants: true } }))!;
  await db.update(s.productVariants).set({ stock: 50 }).where(eq(s.productVariants.id, product.variants[0].id));
  return {
    lines: [{ variantId: product.variants[0].id, quantity: 1 }],
    newAddress: { label: "自宅", recipientName: "同意 テスト", postalCode: "6560000", prefecture: "兵庫県" as const, city: "南あわじ市", line1: "1", phone: "0799000000" },
    agreeTerms,
  };
}

describe("会員登録", () => {
  it("同意の印が無い登録は断る（フォームを通らない直接の呼び出しも）", async () => {
    const email = `consent-none-${Date.now()}@awaji-test.jp`;
    await expect(auth.api.signUpEmail({ body: { email, password, name: "同意なし" }, headers: ip() })).rejects.toThrow(consentCopy.required);
    expect(await db.query.user.findFirst({ where: eq(s.user.email, email) })).toBeUndefined();
  });

  it("登録すると、利用規約とプライバシーポリシーの現在の版への同意が残る", async () => {
    const u = await newMember("signup");
    const rows = await consentsOf(u.id);
    expect(rows.map((r) => [r.document, r.version, r.context]).sort()).toEqual([
      ["privacy", legalVersions.privacy, "signup"],
      ["terms", legalVersions.terms, "signup"],
    ]);
    expect(await consentStatus(u.id)).toBe("current");
  });
});

describe("注文", () => {
  it("現在の版に同意済みなら確認欄なしで注文でき、注文ごとにどの版で売買したかが残る", async () => {
    const u = await newMember("order");
    const res = await placeOrder(await orderInput());
    expect(res.ok).toBe(true);
    const orderId = res.ok ? res.data.orderId : "";
    const rows = await db.select().from(s.termsConsents).where(and(eq(s.termsConsents.userId, u.id), eq(s.termsConsents.orderId, orderId)));
    expect(rows.map((r) => [r.document, r.version, r.context]).sort()).toEqual([
      ["privacy", legalVersions.privacy, "order"],
      ["terms", legalVersions.terms, "order"],
    ]);
  });

  it("規約が改定された（前の版にしか同意していない）なら、同意のチェックが無い注文は断る", async () => {
    const u = await newMember("revised");
    await db.update(s.termsConsents).set({ version: "2000-01-01" }).where(and(eq(s.termsConsents.userId, u.id), eq(s.termsConsents.document, "terms")));
    expect(await consentStatus(u.id)).toBe("revised");

    const refused = await placeOrder(await orderInput(false));
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.fieldErrors?.agreeTerms?.[0]).toBe(consentCopy.required);
    expect((await consentsOf(u.id)).filter((r) => r.context === "order")).toHaveLength(0);

    expect((await placeOrder(await orderInput(true))).ok).toBe(true);
    expect(await consentStatus(u.id)).toBe("current");
  });

  it("同意の記録が無い人（この機能より前の会員）も、最初の注文で同意してもらう", async () => {
    const u = await newMember("legacy");
    await db.delete(s.termsConsents).where(eq(s.termsConsents.userId, u.id));
    expect(await consentStatus(u.id)).toBe("none");
    expect((await placeOrder(await orderInput())).ok).toBe(false);
  });
});

describe("出店申請", () => {
  const application = (agree: boolean) => {
    const fd = new FormData();
    const fields: Record<string, string> = {
      farmName: `同意農園${Date.now()}`, representative: "同意 太郎", phone: "0799-00-0000", postalCode: "656-0000", prefecture: "兵庫県",
      city: "南あわじ市", addressLine: "1-1", tagline: "ひとこと", story: "あ".repeat(40),
    };
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    if (agree) fd.set("agreeTerms", "on");
    return fd;
  };

  it("同意のチェックが無ければ申請できず、あれば申請の時点の版が残る", async () => {
    const u = await newMember("farm");
    const refused = await submitFarmApplication(null, application(false));
    expect(refused.ok).toBe(false);
    expect(await db.query.farms.findFirst({ where: eq(s.farms.ownerId, u.id) })).toBeUndefined();

    expect((await submitFarmApplication(null, application(true))).ok).toBe(true);
    expect((await consentsOf(u.id)).filter((r) => r.context === "farm_application").map((r) => r.version).sort()).toEqual(
      [legalVersions.privacy, legalVersions.terms].sort(),
    );
  });
});
