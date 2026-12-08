/** Product catalog vocabulary: categories, varieties, cultivation, sort/filter options. */
import type { ProductCategory } from "@/db/schema/marketplace";
import type { ImageKey } from "./images";

export const categories: Record<
  ProductCategory,
  { label: string; description: string; image: ImageKey }
> = {
  onion: {
    label: "玉ねぎ（貯蔵）",
    description: "吊り小屋で乾燥熟成させた、甘みの深い定番の淡路島たまねぎ。",
    image: "onionGolden",
  },
  new_onion: {
    label: "新玉ねぎ",
    description: "春だけの採れたて。みずみずしく辛みが少なく、生でサラダに。",
    image: "onionLeaf",
  },
  red_onion: {
    label: "紫玉ねぎ",
    description: "鮮やかな赤紫。マリネやサラダの彩りに。",
    image: "onionRed",
  },
  processed: {
    label: "加工品",
    description: "オニオンスープ、ドレッシング、ドライオニオンなど。",
    image: "onionSoup",
  },
  set: {
    label: "セット・ギフト",
    description: "食べ比べや贈り物に。のし・メッセージ対応。",
    image: "onionBasket",
  },
};

export const categoryKeys = Object.keys(categories) as ProductCategory[];

/** 南あわじで主に栽培される品種 */
export const varieties = [
  "七宝早生7号",
  "ターザン",
  "もみじ3号",
  "アトン",
  "淡路中甲高黄",
  "さつき",
  "猩々赤",
  "その他",
] as const;

export const cultivationMethods = {
  conventional: { label: "慣行栽培", description: "兵庫県の基準に沿った栽培" },
  reduced: { label: "特別栽培", description: "農薬・化学肥料を5割以上削減" },
  hyogo_eco: { label: "ひょうご安心ブランド", description: "残留農薬が国基準の1/10以下" },
  organic: { label: "有機栽培", description: "有機JAS認証" },
  natural: { label: "自然栽培", description: "農薬・肥料不使用" },
} as const;
export type CultivationKey = keyof typeof cultivationMethods;

export const sizeGrades = ["S", "M", "L", "2L", "3L", "混合"] as const;

export const months = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `${i + 1}月` }));

export const productSortOptions = {
  recommended: { label: "おすすめ順" },
  newest: { label: "新着順" },
  popular: { label: "人気順" },
  rating: { label: "評価の高い順" },
  price_asc: { label: "価格の安い順" },
  price_desc: { label: "価格の高い順" },
} as const;
export type ProductSort = keyof typeof productSortOptions;

export const priceRanges = [
  { key: "u2000", label: "〜2,000円", min: 0, max: 2000 },
  { key: "2000-4000", label: "2,000〜4,000円", min: 2000, max: 4000 },
  { key: "4000-7000", label: "4,000〜7,000円", min: 4000, max: 7000 },
  { key: "o7000", label: "7,000円〜", min: 7000, max: Number.MAX_SAFE_INTEGER },
] as const;

/** Variants removed by a farmer but referenced by past orders are soft-removed by pushing sortOrder ≥ this. */
export const REMOVED_VARIANT_SORT = 10_000;

export const catalogLimits = {
  pageSize: 12,
  maxImagesPerProduct: 8,
  maxVariantsPerProduct: 6,
  maxImageBytes: 8 * 1024 * 1024,
  /** レビューに付けられる写真の枚数（#21） */
  maxReviewImages: 3,
  acceptedImageTypes: ["image/jpeg", "image/png", "image/webp", "image/avif"],
  lowStockThreshold: 5,
} as const;

/**
 * 「通常価格」の打ち消し表示（二重価格, #11）。オーナーの決定（Issue #11 のコメント, 2026-09-26）:
 * 販売の記録（variant_price_periods）があるときだけ出す。値下げを始めた時点からさかのぼる lookbackDays のうち
 * 過半（minReferenceShare を超えて）その通常価格で販売していて、かつ最後にその価格で販売していた日から maxGapDays 以内に
 * 値下げしたこと。値下げが maxSaleDays を超えて続いたら出さない。記録は 2026-09 の変更から始めた（それより前の分は無い）。
 * 価格表示ガイドラインの考え方に合わせた想定。最終的には専門家に確認する。
 */
export const comparePricePolicy = {
  /**
   * 二重価格（通常価格の打ち消し表示）を使うか。2026-12-05 にオーナーが「使わない」と決めた（docs/DECISIONS.md §1.8）。
   * false の間は、お客さまに見える読み取り（queries）が通常価格を返さず、生産者の入力欄も出さず、毎日の見直しも動かさない。
   * 列と記録（variant_price_periods）は残す（スキーマは足すだけ。戻すときは true にする）
   */
  enabled: false,
  lookbackDays: 56,
  minReferenceShare: 0.5,
  maxGapDays: 14,
  maxSaleDays: 56,
  /** 生産者の商品フォームの説明 */
  hint: "通常価格は、その価格で販売した記録（値下げ前の8週間のうち4週間を超えて）があるときだけ、お客さまに打ち消し線で表示します",
  reasons: {
    shown: "通常価格を打ち消し線で表示しています",
    notListed: "公開していないため、通常価格は表示していません",
    noRecord: "この通常価格で販売した記録がないため、表示していません",
    tooShort: "値下げ前の8週間に、この通常価格で販売していた期間が半分に満たないため、表示していません",
    gapTooLong: "この通常価格で最後に販売してから2週間より後に値下げしたため、表示していません",
    saleTooLong: "値下げが8週間を超えて続いているため、表示していません",
  },
} as const;

/**
 * 検索エンジン向けの商品一覧（2026-09-27）。カテゴリだけで絞った一覧は「新玉ねぎ 通販」などの検索の入口になるので、
 * それぞれを正規のページ（canonical）として検索に出す。ほかの絞り込み・並び替えはカテゴリ（無ければ全商品）に寄せ、
 * サイト内検索（?q=）の結果は検索に出さない（リンクはたどってよい）。判定は lib/catalog-seo.ts
 */
export const catalogSeoCopy = {
  allTitle: "商品一覧",
  allDescription: "南あわじの農家さんから直送される淡路島たまねぎ・新玉ねぎ・紫玉ねぎ・加工品の一覧。品種・栽培方法・価格帯で絞り込めます。",
  categoryTitle: (label: string) => `淡路島の${label}を産地直送でお取り寄せ`,
  categoryDescription: (label: string, description: string) => `${description}南あわじの農家さんから直送する${label}の一覧です。`,
  pageSuffix: (page: number) => `（${page}ページ目）`,
} as const;
