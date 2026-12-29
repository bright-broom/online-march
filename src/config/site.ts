/** Brand & company master data. The single source for names, contact and legal info. */
export const siteConfig = {
  name: "あわじ玉ねぎマルシェ",
  shortName: "AWAJI MARCHÉ",
  nameEn: "Awaji Onion Marché",
  tagline: "南あわじの畑から、食卓へまっすぐ。",
  description:
    "淡路島・南あわじ市の玉ねぎ農家から直接届く産直マルシェ。甘くてやわらかい淡路島たまねぎを、生産者の顔が見えるかたちでお届けします。",
  keywords: ["淡路島 玉ねぎ", "南あわじ", "産直", "新玉ねぎ", "通販", "農家直送", "マルシェ"],
  locale: "ja_JP",
  region: "兵庫県南あわじ市",
  themeColor: { light: "#fbf7ef", dark: "#141312" },
  contact: {
    /** 公開リポジトリの履歴に個人のアドレスを残さないよう、値は環境変数に置く（ビルド時に埋め込まれる） */
    email: process.env.NEXT_PUBLIC_CONTACT_EMAIL || "hello@awaji-marche.example",
    hours: "平日 9:00〜17:00（土日祝・収穫繁忙期を除く）",
  },
  company: {
    /**
     * 運営者情報（/legal/operator）。運営は売主ではなく、住所と電話番号は載せずに請求があれば開示する
     * （src/config/seller.ts の operatorInfoCopy）。氏名はメールと同じ理由で環境変数に置く。
     */
    operator: "あわじ玉ねぎマルシェ運営事務局",
    representative: process.env.NEXT_PUBLIC_OPERATOR_REPRESENTATIVE || "代表者名（要設定）",
  },
  social: {
    instagram: "https://instagram.com/",
    x: "https://x.com/",
    line: "https://line.me/",
  },
} as const;

export type SiteConfig = typeof siteConfig;
