import { legalContent } from "@/config/content";

/**
 * 規約への同意（Phase 5 ⑥）。版は各文書の updatedAt（config/content.ts）。規約を変えて updatedAt を進めると、
 * 古い版にしか同意していない人は次の注文で同意し直す（checkout の同意欄が必須になる）。
 */
export const legalVersions = {
  terms: legalContent.terms.updatedAt,
  privacy: legalContent.privacy.updatedAt,
} as const;

export const consentCopy = {
  required: "利用規約とプライバシーポリシーへの同意が必要です",
  /** 注文画面: 初めて、または規約が変わった後 */
  checkoutLabel: "利用規約とプライバシーポリシーに同意して注文する",
  checkoutRevised: "利用規約・プライバシーポリシーを改定しました（{date}）。内容をご確認のうえ同意してください。",
  /** 注文画面: 現在の版に同意済み */
  checkoutNotice: "ご注文の確定により、利用規約とプライバシーポリシーに同意したものとします。",
  /** 出店申請 */
  applicationLabel: "利用規約（生産者に関する定めを含む）とプライバシーポリシーに同意して申請する",
} as const;
