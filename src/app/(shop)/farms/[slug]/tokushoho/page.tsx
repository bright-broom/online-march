import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageIntro } from "@/components/shop/page-intro";
import { cancellationPolicy, guideContent } from "@/config/content";
import { routes, shopNav } from "@/config/nav";
import { sellerDisclosureCopy as copy } from "@/config/seller";
import { siteConfig } from "@/config/site";
import { missingSellerFields, sellerDisclosureRows, sellerNameOf } from "@/lib/seller-disclosure";
import { getFarmSellerDisclosure, getPublicFarmSlugs } from "@/server/queries/catalog";

export async function generateStaticParams() {
  // farms/[slug]/page.tsx と同じ理由で、取れないときは仮の値（notFound になる）
  const slugs = await getPublicFarmSlugs().catch(() => []);
  return slugs.length ? slugs.map(({ slug }) => ({ slug })) : [{ slug: "__placeholder__" }];
}

export async function generateMetadata({ params }: PageProps<"/farms/[slug]/tokushoho">): Promise<Metadata> {
  const { slug } = await params;
  const farm = await getFarmSellerDisclosure(slug);
  if (!farm) return { title: "生産者が見つかりません", robots: { index: false } };
  return { title: `${copy.pageTitle}（${sellerNameOf(farm)}）`, alternates: { canonical: routes.farmTokushoho(slug) } };
}

const farmsNavTitle = shopNav.find((n) => n.href === routes.farms)?.title ?? "生産者";
const paymentMethods = guideContent.sections.find((s) => s.id === "payment")?.body ?? "";

export default async function FarmTokushohoPage({ params }: PageProps<"/farms/[slug]/tokushoho">) {
  const { slug } = await params;
  const farm = await getFarmSellerDisclosure(slug);
  if (!farm) notFound();
  const incomplete = missingSellerFields(farm).length > 0;
  const rows = sellerDisclosureRows(farm, siteConfig.name);

  const body = (key: (typeof rows)[number]["key"], value: string): React.ReactNode => {
    if (key === "paymentMethod") return paymentMethods;
    if (key === "returns") {
      return (
        <>
          {cancellationPolicy}
          {value && (
            <>
              <br />
              <span className="mt-2 block font-medium">{copy.returnsNoteHeading}</span>
              {value}
            </>
          )}
        </>
      );
    }
    if (key === "email" && value) return <a href={`mailto:${value}`} className="text-primary hover:underline">{value}</a>;
    if ((key === "address" || key === "phone") && farm.discloseOnRequest) {
      return (
        <Link href={routes.contactAbout("disclosure", { farm: farm.slug })} className="text-primary hover:underline">
          {value}
        </Link>
      );
    }
    return value;
  };

  return (
    <>
      <PageIntro
        crumbs={[{ label: farmsNavTitle, href: routes.farms }, { label: farm.name, href: routes.farm(farm.slug) }, { label: copy.pageTitle }]}
        title={copy.pageTitle}
        lead={sellerNameOf(farm)}
      />
      <div className="container-page max-w-4xl pb-20 sm:pb-28">
        {incomplete ? (
          <p role="note" className="rounded-xl border px-5 py-4 text-sm leading-relaxed">
            {copy.incomplete}{" "}
            <Link href={routes.contact} className="text-primary hover:underline">お問い合わせ</Link>
          </p>
        ) : (
          <div className="overflow-hidden rounded-2xl border">
            <dl className="divide-y">
              {rows.map((r) => (
                <div key={r.key} className="grid grid-cols-1 sm:grid-cols-[14rem_1fr]">
                  <dt className="bg-paper px-5 py-4 text-sm font-semibold">{r.label}</dt>
                  <dd className="px-5 py-4 text-sm leading-relaxed">{body(r.key, r.value)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
          <Link href={routes.legal.tokushoho} className="hover:underline">{siteConfig.name}の運営者情報</Link>
        </p>
      </div>
    </>
  );
}
