/**
 * 会員登録の本文に「規約に同意した」印を付ける（Phase 5 ⑥）。サーバーの hooks.before（server/auth/auth.ts）が
 * これの無い /sign-up/email を断る。Better Auth の型には無い項目なので、型は元のまま返す。
 */
export function withTermsConsent<T extends object>(body: T): T {
  return { ...body, agreeTerms: true };
}
