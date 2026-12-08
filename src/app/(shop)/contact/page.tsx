import type { Metadata } from "next";
import { Suspense } from "react";
import { ContactForm } from "@/components/shop/contact/contact-form";
import { PageIntro } from "@/components/shop/page-intro";
import { Skeleton } from "@/components/ui/skeleton";
import { inquiryCopy, inquiryTopics } from "@/config/inquiry";
import { routes } from "@/config/nav";
import type { InquiryTopic } from "@/db/schema/marketplace";
import { getSessionUser } from "@/server/auth/session";
import { getFarmBySlug, getProductBySlug } from "@/server/queries/catalog";

export const metadata: Metadata = { title: inquiryCopy.pageTitle, alternates: { canonical: routes.contact } };

const isTopic = (v: unknown): v is InquiryTopic => typeof v === "string" && v in inquiryTopics;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** クエリ（種類・対象）とログイン中の名前を読むので Suspense の中（Cache Components） */
async function ContactBody({ searchParams }: { searchParams: PageProps<"/contact">["searchParams"] }) {
  const sp = await searchParams;
  const topic = isTopic(one(sp.topic)) ? (one(sp.topic) as InquiryTopic) : "general";
  const productSlug = one(sp.product);
  const farmSlug = one(sp.farm);
  const [product, farm, user] = await Promise.all([
    productSlug ? getProductBySlug(productSlug) : null,
    farmSlug ? getFarmBySlug(farmSlug) : null,
    getSessionUser(),
  ]);
  const label = product ? `${product.name}（${product.farm.name}）` : farm?.name;
  return (
    <ContactForm
      topic={topic}
      target={{ productSlug: product?.slug, farmSlug: product ? undefined : farm?.slug, label }}
      defaults={{ name: user?.name ?? "", email: user?.email ?? "" }}
    />
  );
}

export default function ContactPage({ searchParams }: PageProps<"/contact">) {
  return (
    <>
      <PageIntro crumbs={[{ label: inquiryCopy.pageTitle }]} title={inquiryCopy.pageTitle} lead={inquiryCopy.lead} />
      <div className="container-page pb-20 sm:pb-28">
        <Suspense fallback={<Skeleton className="h-96 max-w-xl rounded-2xl" />}>
          <ContactBody searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}
