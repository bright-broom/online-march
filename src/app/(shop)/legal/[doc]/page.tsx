import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageIntro } from "@/components/shop/page-intro";
import { legalContent, legalDraft } from "@/config/content";
import { footerNav, routes } from "@/config/nav";
import { operatorInfoCopy } from "@/config/seller";
import { siteConfig } from "@/config/site";
import { sellerNameOf } from "@/lib/seller-disclosure";
import { getSellerDirectory } from "@/server/queries/catalog";
import { cn } from "@/lib/utils";

const docs = Object.keys(routes.legal) as (keyof typeof routes.legal)[];
type Doc = (typeof docs)[number];

const isDoc = (v: string): v is Doc => (docs as string[]).includes(v);
const titleOf = (doc: Doc) =>
  footerNav.flatMap((g) => g.items).find((i) => i.href === routes.legal[doc])?.title ?? doc;

export function generateStaticParams() {
  return docs.map((doc) => ({ doc }));
}

export async function generateMetadata({ params }: PageProps<"/legal/[doc]">): Promise<Metadata> {
  const { doc } = await params;
  if (!isDoc(doc)) return { title: "ページが見つかりません" };
  return { title: titleOf(doc), alternates: { canonical: routes.legal[doc] } };
}

const rowsTable = (rows: { th: string; td: React.ReactNode }[]) => (
  <div className="overflow-hidden rounded-2xl border">
    <dl className="divide-y">
      {rows.map((r) => (
        <div key={r.th} className="grid grid-cols-1 sm:grid-cols-[14rem_1fr]">
          <dt className="bg-paper px-5 py-4 text-sm font-semibold">{r.th}</dt>
          <dd className="px-5 py-4 text-sm leading-relaxed">{r.td}</dd>
        </div>
      ))}
    </dl>
  </div>
);

/** 運営者情報。運営は売主ではない（場の提供と代理受領）。住所・電話は請求により開示 */
function OperatorInfo() {
  const { company, contact, name } = siteConfig;
  const L = operatorInfoCopy.labels;
  const disclose = (
    <Link href={routes.contactAbout("operator")} className="text-primary hover:underline">{operatorInfoCopy.disclose}</Link>
  );
  return rowsTable([
    { th: L.operator, td: company.operator },
    { th: L.representative, td: company.representative },
    { th: L.address, td: disclose },
    { th: L.phone, td: disclose },
    {
      th: L.email,
      td: (
        <>
          <Link href={routes.contact} className="text-primary hover:underline">お問い合わせフォーム</Link>
          <br />
          メール：<a href={`mailto:${contact.email}`} className="text-primary hover:underline">{contact.email}</a>
        </>
      ),
    },
    { th: L.role, td: operatorInfoCopy.role.replace("{platform}", name) },
    { th: L.seller, td: <>{operatorInfoCopy.seller} <Link href={routes.legal.tokushoho} className="text-primary hover:underline">販売事業者の一覧</Link></> },
  ]);
}

/** 特定商取引法に基づく表記。売主は各生産者なので、生産者ごとの表記へ案内する */
async function SellerDirectory() {
  const sellers = await getSellerDirectory();
  return (
    <div className="max-w-prose space-y-6 text-[15px] leading-loose">
      <p>{operatorInfoCopy.directoryLead}</p>
      {sellers.length ? (
        <ul className="divide-y rounded-2xl border">
          {sellers.map((f) => (
            <li key={f.slug}>
              <Link href={routes.farmTokushoho(f.slug)} className="flex items-center justify-between gap-4 px-5 py-3 text-sm hover:bg-muted">
                <span className="font-medium">{sellerNameOf(f)}</span>
                <span className="text-muted-foreground">{f.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{operatorInfoCopy.directoryEmpty}</p>
      )}
      <p className="text-sm">
        お支払い方法・キャンセルの扱いは全生産者で共通です（<Link href={routes.guide} className="text-primary hover:underline">ご利用ガイド</Link>）。運営者については
        <Link href={routes.legal.operator} className="text-primary hover:underline">運営者情報</Link>をご覧ください。
      </p>
    </div>
  );
}

export default async function LegalPage({ params }: PageProps<"/legal/[doc]">) {
  const { doc } = await params;
  if (!isDoc(doc)) notFound();
  const title = titleOf(doc);

  return (
    <>
      <PageIntro crumbs={[{ label: title }]} title={title} />
      <div className="container-page grid grid-cols-1 gap-10 pb-20 sm:pb-28 lg:grid-cols-[14rem_1fr] lg:gap-16">
        <nav aria-label="規約・表記" className="order-last lg:order-first">
          <ul className="space-y-1 lg:sticky lg:top-24">
            {docs.map((d) => (
              <li key={d}>
                <Link
                  href={routes.legal[d]}
                  aria-current={d === doc ? "page" : undefined}
                  className={cn(
                    "block rounded-lg px-3 py-2 text-sm transition-colors",
                    d === doc ? "bg-accent text-accent-foreground font-medium" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {titleOf(d)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <article className="min-w-0">
          {legalDraft && (
            <p role="note" className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
              これは公開前のドラフトです。【要確認】の箇所を含め、運営開始前に内容を確定してください。
            </p>
          )}
          {doc === "tokushoho" ? (
            <SellerDirectory />
          ) : doc === "operator" ? (
            <OperatorInfo />
          ) : (
            <div className="max-w-prose space-y-8 text-[15px] leading-loose">
              <p>{legalContent[doc].intro}</p>
              {legalContent[doc].sections.map((sec) => (
                <section key={sec.heading} className="space-y-2">
                  <h2 className="heading-display text-lg">{sec.heading}</h2>
                  {sec.body.map((para, i) => (
                    <p key={i}>{para}</p>
                  ))}
                </section>
              ))}
              <div className="text-muted-foreground space-y-1 border-t pt-5 text-xs">
                <p>制定・改定日：{legalContent[doc].updatedAt}</p>
                <p>
                  お問い合わせ窓口：{siteConfig.company.operator}（{siteConfig.contact.email}）
                </p>
              </div>
            </div>
          )}
        </article>
      </div>
    </>
  );
}
