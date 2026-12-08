"use client";
import { ExternalLink, Scale } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { toast } from "sonner";
import { SubmitButton } from "@/components/common/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { routes } from "@/config/nav";
import { sellerDisclosureCopy as copy } from "@/config/seller";
import type { SellerDisclosureField } from "@/lib/seller-disclosure";
import { saveFarmSellerInfo } from "@/server/actions/farmer-shop";

type Result = Awaited<ReturnType<typeof saveFarmSellerInfo>>;

const missingLabel: Record<SellerDisclosureField, string> = {
  representative: "代表者名（ショップページ）",
  address: "住所（ショップページ）",
  phone: "電話番号（ショップページ）",
  email: "連絡用メールアドレス（このカード）",
};

/** 販売者情報（特定商取引法の表記）。生産者が売主なので、ここがそろうまで公開ページは「準備中」と出る */
export function SellerInfoCard({
  initial,
  missing,
  farmSlug,
  isPublic,
}: {
  initial: { sellerName: string; sellerEmail: string; discloseOnRequest: boolean; returnPolicyNote: string };
  missing: SellerDisclosureField[];
  farmSlug: string;
  isPublic: boolean;
}) {
  const [disclose, setDisclose] = useState(initial.discloseOnRequest);
  const [state, action] = useActionState<Result | null, FormData>(async (prev, fd) => {
    const res = await saveFarmSellerInfo(prev, fd);
    if (res.ok) toast.success(res.message ?? "保存しました");
    else toast.error(res.error);
    return res;
  }, null);
  const fe = (k: string) => (state && !state.ok ? state.fieldErrors?.[k]?.[0] : undefined);

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Scale className="size-4" />{copy.form.title}</CardTitle>
        <CardDescription>{copy.form.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {missing.length > 0 && (
          <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
            表記に足りない項目があります：{missing.map((m) => missingLabel[m]).join("・")}
          </p>
        )}
        <form action={action}>
          <input type="hidden" name="discloseOnRequest" value={String(disclose)} />
          <FieldGroup>
            <div className="grid gap-6 sm:grid-cols-2">
              <Field data-invalid={!!fe("sellerName")}>
                <FieldLabel htmlFor="seller-name">販売事業者名</FieldLabel>
                <Input id="seller-name" name="sellerName" defaultValue={initial.sellerName} maxLength={60} autoComplete="organization" />
                <FieldDescription>{copy.form.sellerNameHint}</FieldDescription>
                {fe("sellerName") && <FieldError>{fe("sellerName")}</FieldError>}
              </Field>
              <Field data-invalid={!!fe("sellerEmail")}>
                <FieldLabel htmlFor="seller-email">連絡用メールアドレス</FieldLabel>
                <Input id="seller-email" name="sellerEmail" type="email" defaultValue={initial.sellerEmail} maxLength={120} autoComplete="email" required />
                <FieldDescription>{copy.form.emailHint}</FieldDescription>
                {fe("sellerEmail") && <FieldError>{fe("sellerEmail")}</FieldError>}
              </Field>
            </div>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="disclose-on-request">{copy.form.discloseLabel}</FieldLabel>
                <FieldDescription>{copy.form.discloseHint}</FieldDescription>
              </FieldContent>
              <Switch id="disclose-on-request" checked={disclose} onCheckedChange={setDisclose} />
            </Field>
            <Field data-invalid={!!fe("returnPolicyNote")}>
              <FieldLabel htmlFor="return-note">返品・交換についての補足（任意）</FieldLabel>
              <Textarea id="return-note" name="returnPolicyNote" defaultValue={initial.returnPolicyNote} maxLength={500} rows={3} />
              <FieldDescription>{copy.form.returnsHint}</FieldDescription>
              {fe("returnPolicyNote") && <FieldError>{fe("returnPolicyNote")}</FieldError>}
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton className="rounded-full">保存</SubmitButton>
              {isPublic && (
                <Link href={routes.farmTokushoho(farmSlug)} target="_blank" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                  <ExternalLink className="size-3.5" />公開ページで確認
                </Link>
              )}
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
