import "server-only";
import { eq } from "drizzle-orm";
import { legalVersions } from "@/config/consent";
import { db } from "@/db/client";
import { termsConsents, type ConsentContext, type LegalDocument } from "@/db/schema";

type Exec = Pick<typeof db, "insert" | "select">;
const documents = Object.keys(legalVersions) as LegalDocument[];

/** 現在の版の利用規約・プライバシーポリシーに同意したことを記録する（1文書1行。書き換えない） */
export async function recordConsent(input: { userId: string; context: ConsentContext; orderId?: string | null; now?: Date }, exec: Exec = db) {
  await exec.insert(termsConsents).values(
    documents.map((document) => ({
      userId: input.userId,
      document,
      version: legalVersions[document],
      context: input.context,
      orderId: input.orderId ?? null,
      acceptedAt: input.now ?? new Date(),
    })),
  );
}

/**
 * 現在の版への同意の状態。current: すべて同意済み / revised: 前の版には同意していた（規約の改定後）/ none: 記録なし
 */
export async function consentStatus(userId: string, exec: Exec = db): Promise<"current" | "revised" | "none"> {
  const rows = await exec
    .select({ document: termsConsents.document, version: termsConsents.version })
    .from(termsConsents)
    .where(eq(termsConsents.userId, userId));
  if (!rows.length) return "none";
  const current = documents.every((d) => rows.some((r) => r.document === d && r.version === legalVersions[d]));
  return current ? "current" : "revised";
}

/** 現在の版のどれかに、まだ同意していないか */
export async function needsConsent(userId: string, exec: Exec = db): Promise<boolean> {
  return (await consentStatus(userId, exec)) !== "current";
}
