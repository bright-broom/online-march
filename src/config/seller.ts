/**
 * 生産者ごとの「特定商取引法に基づく表記」（食べチョク型: お客さまへの売主は各生産者。docs/DECISIONS.md §1.8）。
 * 表の見出し・決まった文言はここだけに置く。組み立ては lib/seller-disclosure.ts、表示は app/(shop)/farms/[slug]/tokushoho。
 */
export const sellerDisclosureCopy = {
  pageTitle: "特定商取引法に基づく表記",
  /** 住所・電話を載せない生産者の表示（特商法 11条ただし書・施行規則。請求は運営が取り次ぐ） */
  discloseOnRequest: "ご請求があれば遅滞なく開示します（下の「販売者情報の開示を請求する」から）",
  labels: {
    seller: "販売事業者",
    representative: "代表者",
    address: "所在地",
    phone: "電話番号",
    email: "メールアドレス",
    price: "販売価格",
    otherFees: "商品代金以外の必要料金",
    paymentMethod: "お支払い方法",
    paymentTiming: "お支払い時期",
    delivery: "商品の引渡時期",
    returns: "返品・交換・キャンセル",
    receipt: "代金の受け取り",
  },
  price: "各商品ページに税込価格で表示しています。",
  otherFees: "送料（お届け地域・箱のサイズにより算出）。コンビニ払いの場合の手数料はお客さま負担となる場合があります。",
  paymentTiming: "クレジットカード等はご注文時、コンビニ払いはご注文後の期限内にお支払いください。",
  /** {leadTimeDays} は生産者の出荷準備日数 */
  delivery: "ご注文確定後、{leadTimeDays}日以内を目安に発送し、配送日数を経てお届けします。お届け希望日の指定もできます。",
  /** {platform} はサイト名 */
  receipt: "代金は、販売事業者に代わって{platform}の運営者が受け取ります（代理受領）。お支払いが済んだ時点で、販売事業者へのお支払いは完了します。",
  returnsNoteHeading: "この生産者からの補足",
  /** 販売者情報がそろっていないときの表示（公開ページ） */
  incomplete: "この生産者の販売者情報は準備中です。ご不明な点は運営までお問い合わせください。",
  /** 生産者画面のカード */
  form: {
    title: "販売者情報（特定商取引法に基づく表記）",
    description:
      "お客さまへの売主はあなたの農園です。法律で表示が決められている情報で、商品ページから見られる「特定商取引法に基づく表記」に出ます。",
    sellerNameHint: "屋号または氏名・法人名。空にすると農園名を使います。",
    emailHint: "お客さまからの問い合わせを受けるアドレス。",
    discloseLabel: "住所と電話番号を公開ページに載せない",
    discloseHint: "個人で出店している方向け。「ご請求があれば遅滞なく開示します」と表示し、請求は運営が取り次ぎます。運営には住所と電話番号の登録が必要です。",
    returnsHint: "共通のキャンセル方針に加えて伝えたいこと（例：到着後3日以内に写真を添えてご連絡ください）。",
  },
} as const;

/**
 * 運営（プラットフォーム）の情報。運営は売主ではなく、場の提供と代金の代理受領を行う（docs/DECISIONS.md §1.8）。
 * 住所・電話は載せず、請求があれば遅滞なく開示する（オーナーの決定）。
 */
export const operatorInfoCopy = {
  labels: {
    operator: "運営者",
    representative: "代表者",
    address: "所在地",
    phone: "電話番号",
    email: "お問い合わせ",
    role: "運営者の役割",
    seller: "商品の販売事業者",
  },
  disclose: "ご請求があれば遅滞なく開示します（お問い合わせフォームから）",
  /** {platform} はサイト名 */
  role: "{platform}は、生産者が商品を販売する場（オンラインモール）を提供し、お客さまからの代金を生産者に代わって受け取ります（代理受領）。運営者は商品の売主ではありません。",
  seller: "各商品の販売事業者は、それぞれの生産者です。生産者ごとの「特定商取引法に基づく表記」は、各生産者のページと下の一覧からご覧いただけます。",
  /** 運営の「特定商取引法に基づく表記」ページ（生産者の一覧） */
  directoryLead: "当サイトでは、各生産者が売主として商品を販売しています。販売事業者ごとの表記は、次の一覧からご覧ください。",
  directoryEmpty: "現在、販売中の生産者はいません。",
} as const;

/** 領収書（売主＝生産者ごとに1枚。components/mypage/receipt-view.tsx） */
export const receiptCopy = {
  issuerLabel: "発行者（販売事業者）",
  /** {platform} はサイト名 */
  agentNote: "代金は{platform}の運営者が販売事業者に代わって受領しました（代理受領）",
  /** {count} は枚数 */
  multiple: "複数の生産者から購入されたため、領収書は生産者ごとに{count}枚に分かれています。",
} as const;
