"use client";
import { Printer } from "lucide-react";
import { useState } from "react";
import { LogoMark } from "@/components/common/logo";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { receiptCopy } from "@/config/seller";
import { siteConfig } from "@/config/site";
import { taxConfig, taxRates } from "@/config/tax";
import { formatDate, formatNumber } from "@/lib/format";
import type { SellerReceipt } from "@/lib/receipt";

/**
 * Print isolation without touching the dashboard shell: when printing, hide everything
 * except `.receipt-print` (visibility trick keeps layout of the receipt itself intact).
 */
const printCss = `
@media print {
  @page { size: A4; margin: 16mm; }
  body * { visibility: hidden !important; }
  .receipt-print, .receipt-print * { visibility: visible !important; }
  .receipt-print { position: relative; width: 100%; border: 0 !important; box-shadow: none !important; break-after: page; }
  .receipt-list { position: absolute; inset: 0 auto auto 0; width: 100%; }
}`;

export type ReceiptData = {
  /** 注文番号（お客さまに見える番号）。各領収書の No. は出荷単位の番号 */
  orderCode: string;
  issuedAt: Date | string;
  paymentLabel: string;
  defaultName: string;
  /** 売主（生産者）ごとの領収書（lib/receipt.ts#sellerReceipts） */
  receipts: SellerReceipt[];
};

/**
 * 領収書。売主は各生産者なので、生産者ごとに1枚出す（食べチョク型, docs/DECISIONS.md §1.8）。
 * 発行者は生産者、代金は運営が代理受領した旨を添える。生産者が登録番号を入れていれば、その生産者の領収書に載せる。
 */
export function ReceiptView({ data }: { data: ReceiptData }) {
  const [name, setName] = useState(data.defaultName);
  const [purpose, setPurpose] = useState("玉ねぎ代として");
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <style>{printCss}</style>
      <div className="no-print bg-card grid grid-cols-1 gap-4 rounded-xl border p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field>
          <FieldLabel htmlFor="receipt-name">宛名</FieldLabel>
          <Input id="receipt-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </Field>
        <Field>
          <FieldLabel htmlFor="receipt-purpose">但し書き</FieldLabel>
          <Input id="receipt-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={40} />
        </Field>
        <Button onClick={() => window.print()} className="rounded-full">
          <Printer />印刷・PDF保存
        </Button>
        <FieldDescription className="sm:col-span-3">
          {data.receipts.length > 1 ? `${receiptCopy.multiple.replace("{count}", String(data.receipts.length))}` : null}
          印刷画面で「PDFに保存」を選ぶとPDFとして保存できます。宛名・但し書きは印刷前に変更できます（保存はされません）。
        </FieldDescription>
      </div>

      <div className="receipt-list space-y-6">
        {data.receipts.map((r) => (
          <article key={r.code} className="receipt-print bg-background text-foreground rounded-xl border p-8 sm:p-12">
            <header className="flex items-start justify-between gap-6">
              <h1 className="heading-display text-3xl tracking-[0.5em]">領収書</h1>
              <dl className="text-right text-xs leading-relaxed">
                <div><dt className="inline text-muted-foreground">No. </dt><dd className="num inline">{r.code}</dd></div>
                <div><dt className="inline text-muted-foreground">ご注文 </dt><dd className="num inline">{data.orderCode}</dd></div>
                <div><dt className="inline text-muted-foreground">発行日 </dt><dd className="inline">{formatDate(data.issuedAt)}</dd></div>
              </dl>
            </header>

            <p className="mt-10 border-b pb-2 text-xl">
              <span className="font-serif">{name || "　　　　　　"}</span>
              <span className="ml-3 text-base">様</span>
            </p>

            <div className="bg-muted/40 mt-8 flex items-baseline justify-center gap-3 rounded-lg border px-6 py-5">
              <span className="text-sm">金額</span>
              <span className="num text-4xl font-semibold tracking-tight">¥{formatNumber(r.received)}-</span>
              <span className="text-muted-foreground text-xs">（税込）</span>
            </div>

            <p className="mt-6 text-sm">但し　{purpose}</p>
            <p className="mt-1 text-sm">上記正に領収いたしました。</p>

            <table className="mt-8 w-full text-sm">
              <caption className="text-muted-foreground mb-2 text-left text-xs">明細</caption>
              <tbody className="[&_td]:py-1">
                {r.items.map((it, i) => (
                  <tr key={i} className="border-b border-dashed">
                    <td>
                      {it.name}
                      {it.taxRate === taxRates.reduced && <span className="ml-0.5">{taxConfig.reducedMark}</span>}
                    </td>
                    <td className="num text-muted-foreground w-16 text-right">×{it.quantity}</td>
                    <td className="num w-28 text-right">¥{formatNumber(it.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.items.some((it) => it.taxRate === taxRates.reduced) && <p className="text-muted-foreground mt-1 text-xs">{taxConfig.reducedNote}</p>}

            <div className="mt-8 grid gap-8 sm:grid-cols-2">
              <table className="w-full text-sm">
                <caption className="text-muted-foreground mb-2 text-left text-xs">内訳</caption>
                <tbody className="[&_td]:py-1">
                  <tr><td className="text-muted-foreground">商品代金</td><td className="num text-right">¥{formatNumber(r.subtotal)}</td></tr>
                  <tr><td className="text-muted-foreground">送料</td><td className="num text-right">¥{formatNumber(r.shippingFee)}</td></tr>
                  {r.discount > 0 && (
                    <tr><td className="text-muted-foreground">割引</td><td className="num text-right">−¥{formatNumber(r.discount)}</td></tr>
                  )}
                  {r.refunded > 0 && (
                    <tr><td className="text-muted-foreground">返金</td><td className="num text-right">−¥{formatNumber(r.refunded)}</td></tr>
                  )}
                  <tr className="border-t font-medium"><td className="pt-2">{r.refunded > 0 ? "合計（返金後）" : "合計"}</td><td className="num pt-2 text-right">¥{formatNumber(r.received)}</td></tr>
                  {r.taxLines.map((l) => (
                    <tr key={l.rate} className="text-xs">
                      <td className="text-muted-foreground">{l.rate}%対象</td>
                      <td className="num text-right">¥{formatNumber(l.amount)}（うち消費税 ¥{formatNumber(l.tax)}）</td>
                    </tr>
                  ))}
                  <tr><td className="text-muted-foreground text-xs" colSpan={2}>お支払い方法：{data.paymentLabel}</td></tr>
                </tbody>
              </table>
              <div className="space-y-2 text-sm sm:text-right">
                <p className="text-muted-foreground text-xs">{receiptCopy.issuerLabel}</p>
                <p className="font-serif text-base font-semibold">{r.seller.name}</p>
                {r.seller.invoiceRegistrationNumber && <p className="num text-xs">登録番号 {r.seller.invoiceRegistrationNumber}</p>}
                {r.seller.email && <p className="text-muted-foreground text-xs">{r.seller.email}</p>}
                <p className="text-muted-foreground flex items-center gap-1.5 pt-2 text-xs leading-relaxed sm:justify-end">
                  <LogoMark className="size-4 shrink-0" />
                  {receiptCopy.agentNote.replace("{platform}", siteConfig.name)}
                </p>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
