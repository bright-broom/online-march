import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { RatingSummary } from "@/components/common/rating";
import { Button } from "@/components/ui/button";
import { inquiryTopics } from "@/config/inquiry";
import { routes } from "@/config/nav";
import { sellerDisclosureCopy } from "@/config/seller";
import type { ProductDetailDTO } from "@/server/queries/catalog";
import { FarmAvatar } from "../farm-card";
import { FollowButton } from "../follow-button";

/** productSlug を渡すと「この商品を運営に報告」も出す（取引DPF法の申出の窓口） */
export function FarmMiniCard({ farm, productSlug }: { farm: ProductDetailDTO["farm"]; productSlug?: string }) {
  return (
    <aside aria-label="生産者" className="bg-card rounded-2xl border p-4 sm:p-5">
      <div className="flex items-center gap-3.5">
        <FarmAvatar src={farm.avatarImage} name={farm.name} className="size-14 ring-0" />
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground text-[11px]">この商品の生産者</p>
          <Link href={routes.farm(farm.slug)} className="block truncate font-serif text-base font-semibold hover:underline">
            {farm.name}
          </Link>
          <RatingSummary sum={farm.ratingSum} count={farm.ratingCount} />
        </div>
      </div>
      {farm.tagline && <p className="text-muted-foreground mt-3 text-sm leading-relaxed">{farm.tagline}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <FollowButton farmId={farm.id} farmName={farm.name} size="sm" />
        <Button asChild variant="ghost" className="h-8 rounded-full px-3 text-xs">
          <Link href={`${routes.mypage.messages}?f=${farm.id}`}>
            <MessageCircle />
            農家さんに質問する
          </Link>
        </Button>
      </div>
      <p className="text-muted-foreground mt-4 border-t pt-3 text-[11px] leading-relaxed">
        この商品の販売事業者は{farm.name}です。
        <Link href={routes.farmTokushoho(farm.slug)} className="hover:text-primary ml-1 underline underline-offset-2">
          {sellerDisclosureCopy.pageTitle}
        </Link>
        {productSlug && (
          <Link href={routes.contactAbout("report_product", { product: productSlug })} className="hover:text-primary ml-3 underline underline-offset-2">
            {inquiryTopics.report_product.label}
          </Link>
        )}
      </p>
    </aside>
  );
}
