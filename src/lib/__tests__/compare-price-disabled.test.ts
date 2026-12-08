import { describe, expect, it } from "vitest";
import { comparePricePolicy } from "@/config/catalog";
import { cronJobs } from "@/config/cron";
import { jobs } from "@/server/jobs";
import vercelConfig from "../../../vercel.json";

/** オーナーの決定（2026-12-05, docs/DECISIONS.md §1.8）: 二重価格（通常価格の打ち消し表示）は使わない */
describe("二重価格を使わない決定", () => {
  it("設定で止まっている", () => {
    expect(comparePricePolicy.enabled).toBe(false);
  });
  it("毎日の見直しは定期実行から外れ、止まっている警告の対象にもならない", () => {
    expect((vercelConfig.crons ?? []).map((c) => c.path)).not.toContain("/api/cron/compare-prices");
    expect(cronJobs.map((c) => c.job as string)).not.toContain("compare-prices"); // Cloudflare の Cron Triggers
    expect(jobs["compare-prices"]).toMatchObject({ manualOnly: true });
  });
});
