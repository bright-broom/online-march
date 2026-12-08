"use client";
import { Check, Mail, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { inquiryTopics } from "@/config/inquiry";
import { routes } from "@/config/nav";
import { formatDateTime } from "@/lib/format";
import { setInquiryClosed } from "@/server/actions/inquiries";
import type { AdminInquiry } from "@/server/queries/admin";

/** お問い合わせの一覧。返信はメールで行い、ここでは対応済みの印だけ付ける */
export function InquiryList({ rows }: { rows: AdminInquiry[] }) {
  const [pending, start] = useTransition();
  const toggle = (id: string, closed: boolean) =>
    start(async () => {
      const res = await setInquiryClosed({ id, closed });
      if (res.ok) toast.success(res.message ?? "更新しました");
      else toast.error(res.error);
    });

  if (!rows.length) return <p className="text-muted-foreground text-sm">お問い合わせはまだありません。</p>;
  return (
    <ul className="space-y-4">
      {rows.map((r) => (
        <li key={r.id}>
          <Card className={r.status === "closed" ? "opacity-70" : undefined}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <Badge variant={r.status === "open" ? "default" : "secondary"}>{r.status === "open" ? "未対応" : "対応済み"}</Badge>
                {inquiryTopics[r.topic].label}
              </CardTitle>
              <span className="text-muted-foreground text-xs">{formatDateTime(r.createdAt)}</span>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>
                {r.name}（<a href={`mailto:${r.email}`} className="text-primary hover:underline">{r.email}</a>）
              </p>
              {(r.productSlug || r.farmId) && (
                <p className="text-muted-foreground">
                  対象：
                  {r.productSlug ? (
                    <Link href={routes.product(r.productSlug)} className="text-primary hover:underline" target="_blank">{r.productName}</Link>
                  ) : null}
                  {r.farmId && (
                    <>
                      {r.productSlug ? "（" : ""}
                      <Link href={routes.admin.farm(r.farmId)} className="text-primary hover:underline">{r.farmName}</Link>
                      {r.productSlug ? "）" : ""}
                    </>
                  )}
                </p>
              )}
              <p className="bg-muted/50 rounded-lg px-4 py-3 leading-relaxed whitespace-pre-line">{r.body}</p>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline" className="rounded-full">
                  <a href={`mailto:${r.email}?subject=${encodeURIComponent(`Re: ${inquiryTopics[r.topic].label}`)}`}><Mail />メールで返信</a>
                </Button>
                {r.status === "open" ? (
                  <Button size="sm" className="rounded-full" disabled={pending} onClick={() => toggle(r.id, true)}><Check />対応済みにする</Button>
                ) : (
                  <Button size="sm" variant="ghost" className="rounded-full" disabled={pending} onClick={() => toggle(r.id, false)}><RotateCcw />未対応に戻す</Button>
                )}
              </div>
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  );
}
