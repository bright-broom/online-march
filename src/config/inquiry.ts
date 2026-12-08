import type { InquiryTopic } from "@/db/schema";

/**
 * お問い合わせフォーム（/contact）の種類。取引デジタルプラットフォーム法の「運営への申出」（4条）と
 * 販売者情報の開示請求（5条・特商法の「請求により開示」）もここで受ける。運営は /admin/inquiries で対応する。
 */
export const inquiryTopics: Record<InquiryTopic, { label: string; hint: string; target?: "farm" | "product" }> = {
  general: { label: "お問い合わせ", hint: "ご注文・サイトの使い方などについて。注文に関することは、注文番号を書いていただくと早くお答えできます。" },
  report_product: {
    label: "商品を運営に報告する",
    hint: "表示と実物が違う・法律に反するおそれがある・危険があるなど、商品について運営に知らせたいことをお書きください。",
    target: "product",
  },
  report_farm: { label: "生産者を運営に報告する", hint: "生産者の対応や表示について、運営に知らせたいことをお書きください。", target: "farm" },
  disclosure_farm: {
    label: "販売者情報の開示を請求する",
    hint: "住所・電話番号を「請求により開示」としている生産者の情報をお求めの場合。開示の目的（例：返品の連絡のため）をお書きください。",
    target: "farm",
  },
  disclosure_operator: { label: "運営者情報の開示を請求する", hint: "運営者の住所・電話番号をお求めの場合。開示の目的をお書きください。" },
};

export const inquiryCopy = {
  pageTitle: "お問い合わせ",
  lead: "内容を確かめて、ご入力のメールアドレスにお返事します。お返事まで数日いただくことがあります。",
  sent: "送信しました。内容を確かめてご連絡します。",
  adminAlertTitle: "お問い合わせが届きました",
  bodyMax: 2000,
} as const;
