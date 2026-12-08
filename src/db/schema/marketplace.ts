// Marketplace domain tables. See docs/DATA_MODEL.md for the ER overview and state machines.
// Money = integer JPY. Rates = basis points (1000 = 10%). Weights = grams.
import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

/* ─────────────── enums ─────────────── */

export const farmStatus = pgEnum("farm_status", ["pending", "active", "suspended"]);
/** 農園スタッフの権限（#24）。all = オーナーと同じ（精算・振込先口座・スタッフ管理を除く）、shipping = 出荷担当。config/farm-staff.ts */
export const farmMemberAccess = pgEnum("farm_member_access", ["all", "shipping"]);
export const productStatus = pgEnum("product_status", ["draft", "active", "soldout", "archived"]);
export const productCategory = pgEnum("product_category", [
  "onion",
  "new_onion",
  "red_onion",
  "processed",
  "set",
]);
export const orderStatus = pgEnum("order_status", [
  "pending_payment",
  "paid",
  "cancelled",
  "refunded",
]);
export const farmOrderStatus = pgEnum("farm_order_status", [
  "pending_payment",
  "paid",
  "preparing",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
]);
export const carrier = pgEnum("carrier", ["yamato", "japanpost", "sagawa"]);
export const shipmentEventType = pgEnum("shipment_event_type", [
  "order_received",
  "label_created",
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "exception",
  "note",
  "refund",
]);
/**
 * `processing` はどこからも使っていない（送金は pending → paid を1回の条件付き更新で行い、二重送金は冪等キーと
 * Stripe への確認で防いでいる）。enum の値を消すにはマイグレーションを書き換えることになり「足すだけ」の決まり（AGENTS.md）に反するので、
 * 値は残して画面にも出さない（#21）。使う日が来たら config/status.ts の説明と合わせて意味を決める。
 */
export const payoutStatus = pgEnum("payout_status", ["pending", "processing", "paid"]);
export const couponType = pgEnum("coupon_type", ["percent", "fixed"]);
export const notificationType = pgEnum("notification_type", [
  "order",
  "shipping",
  "review",
  "payout",
  "message",
  "system",
  /** フォロー中の農家の新商品（初回公開時に1回だけ。services/product-launch.ts） */
  "product",
]);

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow()
  .$onUpdate(() => new Date());
const userRef = (name = "user_id") =>
  text(name)
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
const userRefRestrict = (name = "user_id") =>
  text(name)
    .notNull()
    .references(() => user.id, { onDelete: "restrict" });

/* ─────────────── farms (出品者ショップ) ─────────────── */

export const farms = pgTable(
  "farms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: userRefRestrict("owner_id").unique(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    tagline: text("tagline").notNull().default(""),
    story: text("story").notNull().default(""),
    representative: text("representative").notNull(),
    postalCode: text("postal_code").notNull().default(""),
    prefecture: text("prefecture").notNull().default("兵庫県"),
    city: text("city").notNull().default("南あわじ市"),
    addressLine: text("address_line").notNull().default(""),
    phone: text("phone").notNull().default(""),
    /**
     * 特定商取引法の表記（生産者が売主。docs/DECISIONS.md §1.8）。空なら農園名を販売事業者名に使う。
     * 住所・電話は discloseOnRequest のとき「請求があれば遅滞なく開示」と出し、開示請求は運営が取り次ぐ
     */
    sellerName: text("seller_name").notNull().default(""),
    sellerEmail: text("seller_email").notNull().default(""),
    discloseOnRequest: boolean("disclose_on_request").notNull().default(false),
    /** 返品・交換についての生産者ごとの補足（共通のキャンセル方針の後ろに出す） */
    returnPolicyNote: text("return_policy_note").notNull().default(""),
    heroImage: text("hero_image"),
    avatarImage: text("avatar_image"),
    gallery: jsonb("gallery").$type<string[]>().notNull().default([]),
    cultivationMethods: jsonb("cultivation_methods").$type<string[]>().notNull().default([]),
    establishedYear: integer("established_year"),
    status: farmStatus("status").notNull().default("pending"),
    /** null = platform default (platform_settings.commissionRateBps) */
    commissionRateBps: integer("commission_rate_bps"),
    stripeAccountId: text("stripe_account_id"),
    stripeOnboarded: boolean("stripe_onboarded").notNull().default(false),
    defaultCarrier: carrier("default_carrier").notNull().default("yamato"),
    /** 生産者の適格請求書発行事業者の登録番号（T＋13桁, 任意, #10）。今は保存と表示だけ（売主の決定待ち） */
    invoiceRegistrationNumber: text("invoice_registration_number"),
    leadTimeDays: integer("lead_time_days").notNull().default(2),
    /** 0=Sun … 6=Sat */
    shipWeekdays: jsonb("ship_weekdays").$type<number[]>().notNull().default([1, 2, 3, 4, 5, 6]),
    freeShippingThreshold: integer("free_shipping_threshold"),
    /**
     * 出荷できない期間の受付停止（お休み）。この日までは新規注文を受けない。
     * 過ぎれば自動で再開するので、農家さんが戻し忘れて売り逃す心配がない。
     */
    pausedUntil: date("paused_until"),
    isFeatured: boolean("is_featured").notNull().default(false),
    ratingSum: integer("rating_sum").notNull().default(0),
    ratingCount: integer("rating_count").notNull().default(0),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [index("farms_status_idx").on(t.status)],
);

/* ─────────────── products ─────────────── */

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id, { onDelete: "cascade" }),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    category: productCategory("category").notNull().default("onion"),
    variety: text("variety").notNull().default(""),
    summary: text("summary").notNull().default(""),
    description: text("description").notNull().default(""),
    highlights: jsonb("highlights").$type<string[]>().notNull().default([]),
    cultivation: text("cultivation").notNull().default("conventional"),
    /** 消費税率（%）。食品は 8（軽減税率）、食品以外は 10。config/tax.ts（#10） */
    taxRate: integer("tax_rate").notNull().default(8),
    storageTips: text("storage_tips").notNull().default(""),
    harvestFrom: integer("harvest_from"),
    harvestTo: integer("harvest_to"),
    status: productStatus("status").notNull().default("draft"),
    isFeatured: boolean("is_featured").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    ratingSum: integer("rating_sum").notNull().default(0),
    ratingCount: integer("rating_count").notNull().default(0),
    soldCount: integer("sold_count").notNull().default(0),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("products_farm_idx").on(t.farmId),
    index("products_status_category_idx").on(t.status, t.category),
  ],
);

export const productVariants = pgTable(
  "product_variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    weightGrams: integer("weight_grams").notNull(),
    price: integer("price").notNull(),
    /** 生産者が入れた「通常価格」。そのままお客さまには出さない（#11）。表示するのは下の displayCompareAtPrice */
    compareAtPrice: integer("compare_at_price"),
    /**
     * お客さまに打ち消し表示してよい「通常価格」（#11）。販売の記録（variant_price_periods）が条件を満たすときだけ入り、
     * それ以外は null。services/price-history.ts が商品の保存・公開状態の変更と毎日の自動処理で決める
     */
    displayCompareAtPrice: integer("display_compare_at_price"),
    stock: integer("stock").notNull().default(0),
    sku: text("sku"),
    isDefault: boolean("is_default").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("variants_product_idx").on(t.productId),
    check("variants_stock_nonneg_chk", sql`${t.stock} >= 0`),
    check("variants_price_nonneg_chk", sql`${t.price} >= 0`),
    check("variants_weight_pos_chk", sql`${t.weightGrams} > 0`),
  ],
);

export const productImages = pgTable(
  "product_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    alt: text("alt").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt,
  },
  (t) => [index("images_product_idx").on(t.productId)],
);

/* ─────────────── customers ─────────────── */

export const addresses = pgTable(
  "addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userRef(),
    label: text("label").notNull().default("自宅"),
    recipientName: text("recipient_name").notNull(),
    recipientKana: text("recipient_kana").notNull().default(""),
    postalCode: text("postal_code").notNull(),
    prefecture: text("prefecture").notNull(),
    city: text("city").notNull(),
    line1: text("line1").notNull(),
    line2: text("line2").notNull().default(""),
    phone: text("phone").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt,
    updatedAt,
  },
  (t) => [index("addresses_user_idx").on(t.userId)],
);

export type AddressSnapshot = {
  recipientName: string;
  recipientKana?: string;
  postalCode: string;
  prefecture: string;
  city: string;
  line1: string;
  line2?: string;
  phone: string;
};

export type GiftOption = { wrapping: boolean; noshi?: string; message?: string };

/* ─────────────── orders ─────────────── */

/** Customer checkout (1 payment). Split into farm_orders per farm. */
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    userId: userRefRestrict(),
    status: orderStatus("status").notNull().default("pending_payment"),
    email: text("email").notNull(),
    subtotal: integer("subtotal").notNull(),
    shippingTotal: integer("shipping_total").notNull(),
    discountTotal: integer("discount_total").notNull().default(0),
    total: integer("total").notNull(),
    couponCode: text("coupon_code"),
    shippingAddress: jsonb("shipping_address").$type<AddressSnapshot>().notNull(),
    gift: jsonb("gift").$type<GiftOption | null>(),
    note: text("note").notNull().default(""),
    desiredDeliveryDate: date("desired_delivery_date"),
    deliveryTimeSlot: text("delivery_time_slot"),
    paymentProvider: text("payment_provider").notNull().default("demo"),
    /** 実際に使われた決済手段（Stripe の payment method type: card / paypay / konbini …）。決済が確定するまで null */
    paymentMethod: text("payment_method"),
    /** コンビニ払い等の支払い番号ページ（Stripe ホスト）。入金待ちの間だけ意味を持つ */
    paymentVoucherUrl: text("payment_voucher_url"),
    /** 支払い番号の有効期限。過ぎると入金できない */
    paymentDueAt: timestamp("payment_due_at", { withTimezone: true }),
    stripeSessionId: text("stripe_session_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("orders_user_idx").on(t.userId),
    index("orders_status_idx").on(t.status),
    index("orders_status_created_idx").on(t.status, t.createdAt),
    index("orders_stripe_session_idx").on(t.stripeSessionId),
    index("orders_stripe_pi_idx").on(t.stripePaymentIntentId),
    check("orders_subtotal_nonneg_chk", sql`${t.subtotal} >= 0`),
    check("orders_shipping_nonneg_chk", sql`${t.shippingTotal} >= 0`),
    check("orders_discount_nonneg_chk", sql`${t.discountTotal} >= 0`),
    check("orders_total_nonneg_chk", sql`${t.total} >= 0`),
  ],
);

/** Per-farm fulfilment unit. Farmers manage these. Shipment fields are inlined (1 shipment per farm order). */
export const farmOrders = pgTable(
  "farm_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id, { onDelete: "restrict" }),
    code: text("code").notNull().unique(),
    status: farmOrderStatus("status").notNull().default("pending_payment"),
    subtotal: integer("subtotal").notNull(),
    shippingFee: integer("shipping_fee").notNull(),
    discount: integer("discount").notNull().default(0),
    commissionRateBps: integer("commission_rate_bps").notNull(),
    commissionAmount: integer("commission_amount").notNull(),
    payoutAmount: integer("payout_amount").notNull(),
    carrier: carrier("carrier").notNull().default("yamato"),
    boxSize: integer("box_size").notNull(),
    boxCount: integer("box_count").notNull().default(1),
    totalWeightGrams: integer("total_weight_grams").notNull(),
    trackingNumber: text("tracking_number"),
    shipByDate: date("ship_by_date"),
    estimatedDeliveryDate: date("estimated_delivery_date"),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** set when money was returned to the customer for this farm order */
    refundedAt: timestamp("refunded_at", { withTimezone: true }),
    refundAmount: integer("refund_amount"),
    /**
     * 配達の問題（持ち戻り・返送・予定を大きく過ぎても届かない。#25）。入っている間は自動で配達完了にしない。
     * 生産者と運営に知らせ、運営が判断する（配達完了にする・返金する）。配送業者の記録で配達完了になれば解ける
     */
    deliveryIssueAt: timestamp("delivery_issue_at", { withTimezone: true }),
    deliveryIssueNote: text("delivery_issue_note"),
    /**
     * お客さまの「キャンセルの依頼」（#18）。出荷準備中になった後は、お客さまは自分で取り消せず依頼になる。
     * 生産者が承認すると全額返金（refundOrder）、断ると `cancelRequestAnswer = "declined"` でそのまま発送へ。
     * 1つの出荷単位に1回だけ。回答するまで生産者は発送済みにできない（services/cancel-requests.ts）
     */
    cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
    cancelRequestReason: text("cancel_request_reason"),
    cancelRequestAnswer: text("cancel_request_answer").$type<"approved" | "declined">(),
    cancelRequestAnsweredAt: timestamp("cancel_request_answered_at", { withTimezone: true }),
    /** 断ったときの生産者からのひとこと（お客さまに届く） */
    cancelRequestReply: text("cancel_request_reply"),
    labelPrintedAt: timestamp("label_printed_at", { withTimezone: true }),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    reviewRequestedAt: timestamp("review_requested_at", { withTimezone: true }),
    farmerNote: text("farmer_note").notNull().default(""),
    payoutId: uuid("payout_id").references((): AnyPgColumn => payouts.id, { onDelete: "set null" }),
    /** payout that deducted this farm order's refund (set only when refunded after being settled) */
    clawbackPayoutId: uuid("clawback_payout_id").references((): AnyPgColumn => payouts.id, { onDelete: "set null" }),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("farm_orders_farm_status_idx").on(t.farmId, t.status),
    index("farm_orders_order_idx").on(t.orderId),
    index("farm_orders_ship_by_idx").on(t.shipByDate),
    index("farm_orders_payout_idx").on(t.payoutId),
    index("farm_orders_clawback_payout_idx").on(t.clawbackPayoutId),
    check("farm_orders_subtotal_nonneg_chk", sql`${t.subtotal} >= 0`),
    check("farm_orders_shipping_nonneg_chk", sql`${t.shippingFee} >= 0`),
    check("farm_orders_discount_nonneg_chk", sql`${t.discount} >= 0`),
    check("farm_orders_commission_bps_chk", sql`${t.commissionRateBps} >= 0 and ${t.commissionRateBps} <= 10000`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmOrderId: uuid("farm_order_id")
      .notNull()
      .references(() => farmOrders.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    variantId: uuid("variant_id").references(() => productVariants.id, { onDelete: "set null" }),
    productName: text("product_name").notNull(),
    variantLabel: text("variant_label").notNull(),
    imageUrl: text("image_url"),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
    weightGrams: integer("weight_grams").notNull(),
    lineTotal: integer("line_total").notNull(),
    /** 購入時点の消費税率（%）。領収書の税率ごとの内訳に使う（#10）。後から商品の税率を変えても過去の注文は変わらない */
    taxRate: integer("tax_rate").notNull().default(8),
  },
  (t) => [
    index("order_items_farm_order_idx").on(t.farmOrderId),
    check("order_items_qty_pos_chk", sql`${t.quantity} > 0`),
    check("order_items_unit_price_nonneg_chk", sql`${t.unitPrice} >= 0`),
    check("order_items_line_total_nonneg_chk", sql`${t.lineTotal} >= 0`),
    check("order_items_tax_rate_chk", sql`${t.taxRate} >= 0 and ${t.taxRate} <= 100`),
  ],
);

export const shipmentEvents = pgTable(
  "shipment_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmOrderId: uuid("farm_order_id")
      .notNull()
      .references(() => farmOrders.id, { onDelete: "cascade" }),
    type: shipmentEventType("type").notNull(),
    message: text("message").notNull().default(""),
    location: text("location"),
    source: text("source").notNull().default("system"),
    /** 操作した人（生産者・スタッフ・運営。#24）。自動処理なら null */
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("shipment_events_fo_idx").on(t.farmOrderId)],
);

/* ─────────────── engagement ─────────────── */

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id, { onDelete: "cascade" }),
    userId: userRef(),
    farmOrderId: uuid("farm_order_id").references(() => farmOrders.id, { onDelete: "set null" }),
    rating: integer("rating").notNull(),
    title: text("title").notNull().default(""),
    body: text("body").notNull().default(""),
    /** お客さまの写真（#21、最大 catalogLimits.maxReviewImages 枚）。自分でアップロードした reviews フォルダの URL だけ（validators/engagement.ts） */
    images: jsonb("images").$type<string[]>().notNull().default([]),
    reply: text("reply"),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    isPublished: boolean("is_published").notNull().default(true),
    createdAt,
  },
  (t) => [
    index("reviews_product_idx").on(t.productId),
    index("reviews_farm_idx").on(t.farmId),
    uniqueIndex("reviews_user_product_order_uq").on(t.userId, t.productId, t.farmOrderId),
    uniqueIndex("reviews_user_product_no_order_uq")
      .on(t.userId, t.productId)
      .where(sql`${t.farmOrderId} is null`),
    check("reviews_rating_range_chk", sql`${t.rating} >= 1 and ${t.rating} <= 5`),
  ],
);

export const favorites = pgTable(
  "favorites",
  {
    userId: userRef(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    createdAt,
  },
  (t) => [primaryKey({ columns: [t.userId, t.productId] })],
);

export const farmFollows = pgTable(
  "farm_follows",
  {
    userId: userRef(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id, { onDelete: "cascade" }),
    createdAt,
  },
  (t) => [primaryKey({ columns: [t.userId, t.farmId] })],
);

/** Customer ⇄ farm messages. Thread key = (farmId, customerId). */
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id, { onDelete: "cascade" }),
    customerId: userRef("customer_id"),
    senderId: userRef("sender_id"),
    farmOrderId: uuid("farm_order_id").references(() => farmOrders.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [index("messages_thread_idx").on(t.farmId, t.customerId)],
);

/* ─────────────── money ─────────────── */

export const payouts = pgTable(
  "payouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id, { onDelete: "restrict" }),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    grossSales: integer("gross_sales").notNull(),
    shippingFees: integer("shipping_fees").notNull(),
    commission: integer("commission").notNull(),
    /** refunds of already-settled farm orders, deducted from this payout (>= 0) */
    refundAdjustment: integer("refund_adjustment").notNull().default(0),
    /** チャージバックで運営が負けた分のうち、この農園の負担として差し引いた額（>= 0, Phase 5 ⑦, dispute_deductions） */
    disputeAdjustment: integer("dispute_adjustment").notNull().default(0),
    amount: integer("amount").notNull(),
    orderCount: integer("order_count").notNull(),
    status: payoutStatus("status").notNull().default("pending"),
    stripeTransferId: text("stripe_transfer_id"),
    /** why the last automatic transfer did not go through (insufficient platform balance, Stripe error) */
    transferError: text("transfer_error"),
    transferAttemptedAt: timestamp("transfer_attempted_at", { withTimezone: true }),
    scheduledFor: date("scheduled_for"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [
    index("payouts_farm_idx").on(t.farmId),
    index("payouts_status_scheduled_idx").on(t.status, t.scheduledFor),
    check("payouts_refund_adj_nonneg_chk", sql`${t.refundAdjustment} >= 0`),
    check("payouts_dispute_adj_nonneg_chk", sql`${t.disputeAdjustment} >= 0`),
    check("payouts_order_count_nonneg_chk", sql`${t.orderCount} >= 0`),
  ],
);

export const coupons = pgTable(
  "coupons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    description: text("description").notNull().default(""),
    type: couponType("type").notNull(),
    value: integer("value").notNull(),
    minSubtotal: integer("min_subtotal").notNull().default(0),
    maxUses: integer("max_uses"),
    /** お一人さま1回まで（キャンセルした注文は数えない）。#21 */
    oncePerUser: boolean("once_per_user").notNull().default(false),
    usedCount: integer("used_count").notNull().default(0),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt,
  },
  (t) => [
    check("coupons_used_count_nonneg_chk", sql`${t.usedCount} >= 0`),
    check("coupons_value_nonneg_chk", sql`${t.value} >= 0`),
    check("coupons_min_subtotal_nonneg_chk", sql`${t.minSubtotal} >= 0`),
  ],
);

/** 返金台帳（複数回の部分返金・任意金額返金・Stripe Refund ID の記録） */
export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    farmOrderId: uuid("farm_order_id")
      .notNull()
      .references(() => farmOrders.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    reason: text("reason").notNull().default(""),
    actorSource: text("actor_source").$type<"admin" | "farmer" | "customer">().notNull().default("admin"),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    stripeRefundId: text("stripe_refund_id"),
    createdAt,
  },
  (t) => [
    index("refunds_order_idx").on(t.orderId),
    index("refunds_farm_order_idx").on(t.farmOrderId),
    check("refunds_amount_pos_chk", sql`${t.amount} > 0`),
  ],
);

/* ─────────────── platform ─────────────── */

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userRef(),
    type: notificationType("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    href: text("href"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt)],
);

export const announcements = pgTable("announcements", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  audience: text("audience").$type<"all" | "customer" | "farmer">().notNull().default("all"),
  isPublished: boolean("is_published").notNull().default(true),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt,
});

/** Admin-editable overrides of src/config defaults. Read via server/queries/settings.ts. */
export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt,
});

/** Automation audit log (cron jobs, webhooks). */
export const jobRuns = pgTable(
  "job_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    job: text("job").notNull(),
    status: text("status").$type<"success" | "error">().notNull(),
    trigger: text("trigger").$type<"cron" | "manual" | "webhook">().notNull().default("cron"),
    summary: jsonb("summary").$type<Record<string, unknown>>().notNull().default({}),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("job_runs_job_idx").on(t.job, t.startedAt)],
);

/**
 * Stripe を使わない農家の振込先口座（#20）。運営が銀行振込するときに見る。1農園1件。
 * 口座番号は暗号化して保存し（services/bank-account.ts）、画面には下4桁だけ出す。farms とは別テーブルにして、
 * 農園を読む多くのクエリに口座情報が紛れ込まないようにしている。
 */
export const farmBankAccounts = pgTable("farm_bank_accounts", {
  farmId: uuid("farm_id")
    .primaryKey()
    .references(() => farms.id, { onDelete: "cascade" }),
  bankName: text("bank_name").notNull(),
  bankCode: text("bank_code").notNull(),
  branchName: text("branch_name").notNull(),
  branchCode: text("branch_code").notNull(),
  /** config/payments.ts#bankAccountTypes */
  accountType: text("account_type").notNull(),
  /** AES-256-GCM（鍵は BETTER_AUTH_SECRET から導出）。平文では持たない */
  accountNumberEnc: text("account_number_enc").notNull(),
  accountNumberLast4: text("account_number_last4").notNull(),
  /** 口座名義（全角カナ） */
  holderKana: text("holder_kana").notNull(),
  createdAt,
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * 規格ごとの販売の記録（#11, 二重価格表示の根拠）。「この価格で公開していた期間」を1行ずつ持つ。
 * 公開中（商品が active・規格が削除されていない）に価格が変わるか、公開をやめたら endedAt を入れて閉じ、新しい行を開く。
 * 消さない・書き換えない（閉じるだけ）。services/price-history.ts
 */
export const variantPricePeriods = pgTable(
  "variant_price_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    price: integer("price").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [index("variant_price_periods_variant_idx").on(t.variantId, t.startedAt)],
);

/**
 * 農園のスタッフ（#24）。オーナー（farms.ownerId）が招待し、招待されたアドレスのアカウントで参加すると userId が入る。
 * 招待中は userId が null。トークンは sha256 だけを持つ（平文はメールのリンクにだけ出る）。
 * 1人1農園まで（userId の一意制約）。1農園の人数上限は config/farm-staff.ts#farmStaffPolicy。
 * ロールは変えない（購入者のアカウントのまま）。権限の判定は server/auth/guards.ts#farmAccessOf。
 */
export const farmMembers = pgTable(
  "farm_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id, { onDelete: "cascade" }),
    /** 招待したアドレス（小文字） */
    email: text("email").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    access: farmMemberAccess("access").notNull(),
    tokenHash: text("token_hash"),
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
    invitedAt: timestamp("invited_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("farm_members_farm_email_uq").on(t.farmId, t.email),
    uniqueIndex("farm_members_user_uq").on(t.userId),
    uniqueIndex("farm_members_token_uq").on(t.tokenHash),
  ],
);

/**
 * 運営の操作記録（#19）。誰が・いつ・何に・何をしたか。消さない・書き換えない（追記だけ）。
 * actorEmail は操作した時点の控え（あとで退会・アドレス変更しても誰の操作か分かるように）。
 */
export const adminAuditLogs = pgTable(
  "admin_audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    actorEmail: text("actor_email").notNull(),
    /** config/audit.ts#auditActions のキー */
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    /** 画面に出す一文（例: 「阿波ファーム の手数料率を 10% → 8% に変更」） */
    summary: text("summary").notNull(),
    /** 変更前後の値など。金額・率は整数のまま */
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    createdAt,
  },
  (t) => [index("admin_audit_logs_created_idx").on(t.createdAt), index("admin_audit_logs_target_idx").on(t.targetType, t.targetId)],
);

/* ─────────────── relations (for db.query.*) ─────────────── */

export const farmsRelations = relations(farms, ({ one, many }) => ({
  owner: one(user, { fields: [farms.ownerId], references: [user.id] }),
  products: many(products),
  farmOrders: many(farmOrders),
  reviews: many(reviews),
  payouts: many(payouts),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  farm: one(farms, { fields: [products.farmId], references: [farms.id] }),
  variants: many(productVariants),
  images: many(productImages),
  reviews: many(reviews),
}));

export const productVariantsRelations = relations(productVariants, ({ one }) => ({
  product: one(products, { fields: [productVariants.productId], references: [products.id] }),
}));

export const productImagesRelations = relations(productImages, ({ one }) => ({
  product: one(products, { fields: [productImages.productId], references: [products.id] }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(user, { fields: [orders.userId], references: [user.id] }),
  farmOrders: many(farmOrders),
}));

export const farmOrdersRelations = relations(farmOrders, ({ one, many }) => ({
  order: one(orders, { fields: [farmOrders.orderId], references: [orders.id] }),
  farm: one(farms, { fields: [farmOrders.farmId], references: [farms.id] }),
  items: many(orderItems),
  events: many(shipmentEvents),
  refunds: many(refunds),
}));

export const refundsRelations = relations(refunds, ({ one }) => ({
  order: one(orders, { fields: [refunds.orderId], references: [orders.id] }),
  farmOrder: one(farmOrders, { fields: [refunds.farmOrderId], references: [farmOrders.id] }),
  actor: one(user, { fields: [refunds.actorId], references: [user.id] }),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  farmOrder: one(farmOrders, { fields: [orderItems.farmOrderId], references: [farmOrders.id] }),
  product: one(products, { fields: [orderItems.productId], references: [products.id] }),
}));

export const shipmentEventsRelations = relations(shipmentEvents, ({ one }) => ({
  farmOrder: one(farmOrders, { fields: [shipmentEvents.farmOrderId], references: [farmOrders.id] }),
  actor: one(user, { fields: [shipmentEvents.actorId], references: [user.id] }),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  product: one(products, { fields: [reviews.productId], references: [products.id] }),
  farm: one(farms, { fields: [reviews.farmId], references: [farms.id] }),
  user: one(user, { fields: [reviews.userId], references: [user.id] }),
}));

export const payoutsRelations = relations(payouts, ({ one }) => ({
  farm: one(farms, { fields: [payouts.farmId], references: [farms.id] }),
}));

/* ─────────────── inferred types ─────────────── */

export type Farm = typeof farms.$inferSelect;
export type Product = typeof products.$inferSelect;
export type ProductVariant = typeof productVariants.$inferSelect;
export type ProductImage = typeof productImages.$inferSelect;
export type Address = typeof addresses.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type FarmOrder = typeof farmOrders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
export type ShipmentEvent = typeof shipmentEvents.$inferSelect;
export type Review = typeof reviews.$inferSelect;
export type Payout = typeof payouts.$inferSelect;
export type Refund = typeof refunds.$inferSelect;
export type Coupon = typeof coupons.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Announcement = typeof announcements.$inferSelect;
export type JobRun = typeof jobRuns.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type FarmMember = typeof farmMembers.$inferSelect;
export type VariantPricePeriod = typeof variantPricePeriods.$inferSelect;
export type FarmMemberAccess = (typeof farmMemberAccess.enumValues)[number];

export type FarmStatus = (typeof farmStatus.enumValues)[number];
export type ProductStatus = (typeof productStatus.enumValues)[number];
export type ProductCategory = (typeof productCategory.enumValues)[number];
export type OrderStatus = (typeof orderStatus.enumValues)[number];
export type FarmOrderStatus = (typeof farmOrderStatus.enumValues)[number];
export type Carrier = (typeof carrier.enumValues)[number];
export type ShipmentEventType = (typeof shipmentEventType.enumValues)[number];
export type PayoutStatus = (typeof payoutStatus.enumValues)[number];
export type AdminAuditLog = typeof adminAuditLogs.$inferSelect;
export type NotificationType = (typeof notificationType.enumValues)[number];

/* ─────────────── inquiries (お問い合わせ・運営への報告・開示請求。取引DPF法) ─────────────── */

/**
 * general: お問い合わせ / report_product・report_farm: 運営への報告（取引DPF法 4条の申出）/
 * disclosure_farm: 販売者情報の開示請求（特商法の「請求により開示」・取引DPF法 5条）/ disclosure_operator: 運営者情報の開示請求
 */
export const inquiryTopic = pgEnum("inquiry_topic", ["general", "report_product", "report_farm", "disclosure_farm", "disclosure_operator"]);
export const inquiryStatus = pgEnum("inquiry_status", ["open", "closed"]);

export const inquiries = pgTable(
  "inquiries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    topic: inquiryTopic("topic").notNull(),
    status: inquiryStatus("status").notNull().default("open"),
    /** ログインして送った場合だけ。退会しても問い合わせの記録は残す */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    body: text("body").notNull(),
    farmId: uuid("farm_id").references(() => farms.id, { onDelete: "set null" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by").references(() => user.id, { onDelete: "set null" }),
    /** 対応のメモ（運営だけが見る） */
    note: text("note").notNull().default(""),
    createdAt,
  },
  (t) => [index("inquiries_status_created_idx").on(t.status, t.createdAt), index("inquiries_farm_idx").on(t.farmId)],
);

export type InquiryTopic = (typeof inquiryTopic.enumValues)[number];
export type Inquiry = typeof inquiries.$inferSelect;

/**
 * 規約への同意の記録（Phase 5 ⑥, docs/LAUNCH_PLAN.md）。どの版（config/content.ts の legalContent[doc].updatedAt）に、
 * いつ・どの場面で同意したか。会員登録・注文ごと・出店申請・規約改定後の再同意で1行ずつ足す（書き換えない）。
 * 退会したら本人のデータとして消える（cascade）。
 */
export const legalDocument = pgEnum("legal_document", ["terms", "privacy"]);
export const consentContext = pgEnum("consent_context", ["signup", "order", "farm_application", "reconsent"]);
export const termsConsents = pgTable(
  "terms_consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    document: legalDocument("document").notNull(),
    version: text("version").notNull(),
    context: consentContext("context").notNull(),
    /** 注文時の同意なら、その注文（どの版の規約で売買したかを後から引ける） */
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("terms_consents_user_doc_idx").on(t.userId, t.document, t.acceptedAt), index("terms_consents_order_idx").on(t.orderId)],
);
export type LegalDocument = (typeof legalDocument.enumValues)[number];
export type ConsentContext = (typeof consentContext.enumValues)[number];

/**
 * チャージバック（Phase 5 ⑦）。お客さまがカード会社に支払いの異議を申し立てると Stripe が charge.dispute.* を送る。
 * 届いたら運営に通知し、運営が負けた（status=lost）ときは、その注文の生産者ごとに負担額（dispute_deductions）を作り、
 * 次の月次精算（close-payouts）で差し引く。異議の手数料は運営の負担（docs/PAYMENTS.md）。
 */
export const paymentDisputes = pgTable(
  "payment_disputes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    stripeDisputeId: text("stripe_dispute_id").notNull(),
    amount: integer("amount").notNull(),
    reason: text("reason").notNull().default(""),
    /** Stripe の status（warning_needs_response / needs_response / under_review / won / lost など）をそのまま */
    status: text("status").notNull(),
    evidenceDueBy: timestamp("evidence_due_by", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [uniqueIndex("payment_disputes_stripe_uq").on(t.stripeDisputeId), index("payment_disputes_order_idx").on(t.orderId)],
);

/** 負けたチャージバックの、出荷単位ごとの生産者の負担。payoutId は差し引いた精算（まだなら null） */
export const disputeDeductions = pgTable(
  "dispute_deductions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    disputeId: uuid("dispute_id")
      .notNull()
      .references(() => paymentDisputes.id, { onDelete: "cascade" }),
    farmId: uuid("farm_id")
      .notNull()
      .references(() => farms.id, { onDelete: "restrict" }),
    farmOrderId: uuid("farm_order_id")
      .notNull()
      .references(() => farmOrders.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    payoutId: uuid("payout_id").references(() => payouts.id, { onDelete: "set null" }),
    createdAt,
  },
  (t) => [
    uniqueIndex("dispute_deductions_dispute_fo_uq").on(t.disputeId, t.farmOrderId),
    index("dispute_deductions_farm_payout_idx").on(t.farmId, t.payoutId),
    check("dispute_deductions_amount_pos_chk", sql`${t.amount} > 0`),
  ],
);
export type PaymentDispute = typeof paymentDisputes.$inferSelect;
