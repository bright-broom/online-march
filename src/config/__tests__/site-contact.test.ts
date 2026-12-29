import { afterEach, describe, expect, it, vi } from "vitest";

const contactEmail = async () => {
  vi.resetModules();
  return (await import("../site")).siteConfig.contact.email;
};

describe("問い合わせメール", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("NEXT_PUBLIC_CONTACT_EMAIL を使う", async () => {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", "support@marche.test");
    expect(await contactEmail()).toBe("support@marche.test");
  });

  it("未設定なら仮のアドレスのまま（本番公開チェックが止める）", async () => {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", "");
    expect(await contactEmail()).toMatch(/\.example$/);
  });
});
