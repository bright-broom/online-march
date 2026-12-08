import { taxBreakdown } from "@/lib/tax";

/**
 * 領収書に載せる金額。一部の出荷単位だけ返金した注文は、お受け取りした額（支払額 − 返金額）で発行する（#4）。
 * 以前は返金後も支払時の合計のままで、実際に受け取った額と合わなかった。
 * 受け取った額が0（全額返金・未払い）なら発行しない。
 */
export type ReceiptOrder = {
  status: string;
  paidAt: Date | null;
  total: number;
  farmOrders: { refundedAt: Date | null; refundAmount: number | null }[];
};

export function receiptAmounts(order: ReceiptOrder): { paid: number; refunded: number; received: number } | null {
  if (!order.paidAt || (order.status !== "paid" && order.status !== "refunded")) return null;
  const refunded = order.farmOrders.reduce((a, f) => a + (f.refundedAt ? (f.refundAmount ?? 0) : 0), 0);
  const received = Math.max(0, order.total - refunded);
  if (received === 0) return null;
  return { paid: order.total, refunded: Math.min(refunded, order.total), received };
}

/** 領収書の税率ごとの内訳（#10）。返金した出荷単位は、その出荷単位の中で按分して差し引く（lib/tax.ts） */
export function receiptTaxLines(order: {
  farmOrders: { refundedAt: Date | null; refundAmount: number | null; shippingFee: number; discount: number; items: { lineTotal: number; taxRate: number }[] }[];
}) {
  return taxBreakdown(
    order.farmOrders.map((fo) => ({
      items: fo.items,
      shippingFee: fo.shippingFee,
      discount: fo.discount,
      refunded: fo.refundedAt ? (fo.refundAmount ?? 0) : 0,
    })),
  );
}

/** 生産者ごとの領収書に使う出荷単位（getOrderSummary の farmOrders） */
export type SellerReceiptFarmOrder = {
  code: string;
  refundedAt: Date | null;
  refundAmount: number | null;
  subtotal: number;
  shippingFee: number;
  discount: number;
  farm: { name: string; sellerName: string; sellerEmail: string; invoiceRegistrationNumber: string | null };
  items: { productName: string; variantLabel: string; quantity: number; lineTotal: number; taxRate: number }[];
};

/**
 * 領収書は売主（生産者）ごとに1枚（食べチョク型。docs/DECISIONS.md §1.8）。発行者は生産者、代金は運営が代理受領。
 * 金額は出荷単位の（商品代金 + 送料 − 割引 − 返金）。受け取った額が 0 の生産者（全額返金・キャンセル）の分は出さない。
 * 未払い・キャンセルの注文は空（receiptAmounts と同じ条件）。
 */
export function sellerReceipts(order: { status: string; paidAt: Date | null; farmOrders: SellerReceiptFarmOrder[] }) {
  if (!order.paidAt || (order.status !== "paid" && order.status !== "refunded")) return [];
  return order.farmOrders
    .map((fo) => {
      const paid = fo.subtotal + fo.shippingFee - fo.discount;
      const refunded = fo.refundedAt ? Math.min(fo.refundAmount ?? 0, paid) : 0;
      return {
        code: fo.code,
        seller: {
          name: fo.farm.sellerName.trim() || fo.farm.name,
          email: fo.farm.sellerEmail,
          invoiceRegistrationNumber: fo.farm.invoiceRegistrationNumber,
        },
        subtotal: fo.subtotal,
        shippingFee: fo.shippingFee,
        discount: fo.discount,
        refunded,
        received: Math.max(0, paid - refunded),
        items: fo.items.map((it) => ({ name: `${it.productName}（${it.variantLabel}）`, quantity: it.quantity, lineTotal: it.lineTotal, taxRate: it.taxRate })),
        taxLines: taxBreakdown([{ items: fo.items, shippingFee: fo.shippingFee, discount: fo.discount, refunded }]),
      };
    })
    .filter((r) => r.received > 0);
}
export type SellerReceipt = ReturnType<typeof sellerReceipts>[number];
