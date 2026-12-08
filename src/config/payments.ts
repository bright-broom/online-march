import { shippingPolicy } from "./shipping";

/**
 * 決済手段。Stripe Checkout は **dynamic payment methods** を使う（`payment_method_types` を送らない）ため、
 * 実際にお客さまへ表示されるのは Stripe ダッシュボード（設定 → 決済手段）で有効にしたものだけ。
 * ここはサイト側の「案内する決済手段」と、アプリが扱えるようにするための性質の定義。
 * 手順は docs/PAYMENTS.md §決済手段。
 */
export type PaymentMethodKind =
  /** 決済ページを離れた瞬間に入金が確定する（カード・ウォレット） */
  | "instant"
  /** 外部アプリへ遷移して支払う。戻ってきた時点で入金が確定する */
  | "redirect"
  /** 支払い番号だけ先に発行され、入金は後日（コンビニ払い等）。入金まで注文は pending_payment */
  | "deferred";

export type PaymentMethodInfo = {
  /** Stripe の payment method type（`charge.payment_method_details.type` と同じ値） */
  id: string;
  label: string;
  kind: PaymentMethodKind;
  /** 決済ページ・よくある質問で並べて案内するか（カード内包の Apple Pay 等は false） */
  listed: boolean;
};

export const paymentConfig = {
  methods: [
    { id: "card", label: "クレジットカード", kind: "instant", listed: true },
    { id: "paypay", label: "PayPay", kind: "redirect", listed: true },
    { id: "konbini", label: "コンビニ払い", kind: "deferred", listed: true },
    { id: "link", label: "Link（Stripe）", kind: "instant", listed: false },
    { id: "apple_pay", label: "Apple Pay", kind: "instant", listed: true },
    { id: "google_pay", label: "Google Pay", kind: "instant", listed: true },
    { id: "customer_balance", label: "銀行振込", kind: "deferred", listed: false },
  ] satisfies PaymentMethodInfo[] as PaymentMethodInfo[],
  /** カード会社ブランドの案内文（決済ページの補足） */
  cardBrands: "Visa / Mastercard / JCB / American Express / Diners Club",
  konbini: {
    /**
     * 支払い番号の有効期限（日）。自動キャンセルまでの猶予（asyncPaymentTtlDays）より短くする。
     * 逆だと「キャンセル済みの注文にお客さまが入金できてしまう」時間が生まれる。
     */
    expiresAfterDays: 3,
  },
  /** Checkout セッションの有効期限（分）= 未入金注文を自動キャンセルするまでの時間 */
  sessionTtlMinutes: shippingPolicy.pendingPaymentTtlMinutes,
} as const;

const byId = new Map(paymentConfig.methods.map((m) => [m.id, m]));

/** Stripe が返す payment method type を日本語ラベルに。未知の手段はそのまま表示する（決済は成立しているため） */
export const paymentMethodLabel = (id?: string | null) => (id ? (byId.get(id)?.label ?? id) : null);

/** 支払い番号だけ先に発行されるタイプ（入金待ちの案内が必要） */
export const isDeferredPaymentMethod = (id?: string | null) => Boolean(id && byId.get(id)?.kind === "deferred");

/** 決済ページ・FAQ で「ご利用いただけるお支払い方法」として並べる文言 */
export const listedPaymentMethodLabels = paymentConfig.methods.filter((m) => m.listed).map((m) => m.label);

if (paymentConfig.konbini.expiresAfterDays >= shippingPolicy.asyncPaymentTtlDays) {
  throw new Error("konbini.expiresAfterDays must be shorter than shippingPolicy.asyncPaymentTtlDays");
}

/** Stripe の決済画面で「戻る」を押したときの戻り先（/cart）に付けるクエリ。値は注文ID（#17） */
export const checkoutCanceledParam = "canceled_order";

/** 決済画面から戻ってきたときにカートに出す案内（#17）。キーは AbandonedCheckout["kind"] */
export const checkoutCanceledCopy = {
  cancelled: { title: "お支払いを中断しました", body: "ご注文は取り消しました（お代金はいただいていません）。カートの商品はそのまま残っていますので、もう一度ご注文いただけます。" },
  paid: { title: "お支払いは完了しています", body: "ご注文を受け付けました。確定までに少し時間がかかることがあります。ご注文の状況は注文履歴でご確認いただけます。" },
  awaiting_payment: { title: "お支払い番号を発行済みです", body: "期限までにコンビニでお支払いください。お支払いが確認できるとご注文が確定します。支払い番号は注文履歴でもご確認いただけます。" },
  not_pending: { title: "お支払いを中断しました", body: "カートの商品はそのまま残っています。ご注文の状況は注文履歴でご確認いただけます。" },
} as const;

/** 振込先口座（Stripe を使わない農家, #20）の預金種目 */
export const bankAccountTypes = { ordinary: "普通", checking: "当座" } as const;
export type BankAccountType = keyof typeof bankAccountTypes;

/** クーポンの「お一人さま1回まで」（#21）。キャンセルした注文は数えない（返金した注文は使ったものとして数える）。 */
export const couponOncePerUserCopy = {
  label: "お一人さま1回まで",
  description: "同じお客さまは1回だけ使えます（キャンセルした注文は数えません）。",
  used: "このクーポンはお一人さま1回までです（すでにご利用済みです）",
} as const;

/** 「注文を確定する」を押せないときに、ボタンの下に出す理由（components/checkout/checkout-view.tsx#blockedReason） */
export const checkoutBlockedCopy = {
  prefecture: "お届け先の都道府県を選ぶと、送料とお届け日が決まり、注文できるようになります",
  quoting: "送料とお届け日を計算しています",
  unavailable: "販売が終わった商品がカートにあります。カートから外してください",
  stock: "在庫が足りない商品があります。数量を減らしてください",
  coupon: "このクーポンは使えません。クーポンを外すか、別のコードを入れてください",
  quoteError: "送料を計算できませんでした。少し待ってから、もう一度お試しください",
} as const;

/**
 * チャージバック（Phase 5 ⑦, services/disputes.ts）。理由は Stripe の dispute.reason。
 * 負けた分は生産者の負担として次の精算で差し引く（出荷単位ごとに、その出荷の振込額まで）。異議の手数料は運営の負担。
 */
export const disputeCopy = {
  openedTitle: "チャージバック（支払いへの異議）が届きました",
  /** {code} 注文番号 / {amount} 金額 / {reason} 理由 / {due} 証拠の提出期限 */
  openedBody: "注文 {code}・{amount}（{reason}）。{due}までに Stripe のダッシュボードから反証を提出してください。",
  lostTitle: "チャージバックが確定しました（返金扱い）",
  /** {code} {amount} */
  lostAdminBody: "注文 {code}・{amount}。生産者ごとの負担を次の精算で差し引きます。",
  /** 生産者向け: {code} 出荷番号 / {amount} 差し引く額 */
  lostFarmBody: "お客さまのカード会社への異議申し立てにより、出荷 {code} の代金 {amount} が返金扱いになりました。次回の精算から差し引きます。",
  wonTitle: "チャージバックに勝ちました",
  statementLabel: "チャージバックの差し引き",
  reasons: {
    fraudulent: "不正利用の申し立て",
    product_not_received: "商品が届かない",
    product_unacceptable: "商品に問題がある",
    duplicate: "二重請求",
    credit_not_processed: "返金されていない",
    unrecognized: "身に覚えがない",
    subscription_canceled: "解約済み",
    general: "その他",
  } as Record<string, string>,
} as const;
