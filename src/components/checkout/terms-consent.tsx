"use client";
import Link from "next/link";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { consentCopy, legalVersions } from "@/config/consent";
import { routes } from "@/config/nav";

export type ConsentState = "current" | "revised" | "none";

/**
 * 注文画面の規約への同意（Phase 5 ⑥）。現在の版に同意していない（初めて・改定後）ときだけチェックを求める。
 * 同意済みなら「確定で同意したものとする」の一文だけ。どちらでも注文ごとに版を記録する（server/actions/checkout.ts）。
 */
export function TermsConsent({ state, checked, onChange, error }: { state: ConsentState; checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  if (state === "current") return <p className="text-muted-foreground text-xs leading-relaxed">{consentCopy.checkoutNotice}</p>;
  return (
    <div className="space-y-1.5">
      {state === "revised" && <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-300">{consentCopy.checkoutRevised.replace("{date}", legalVersions.terms)}</p>}
      <Field orientation="horizontal" data-invalid={!!error || undefined}>
        <Checkbox id="agree-terms" checked={checked} onCheckedChange={(v) => onChange(v === true)} aria-invalid={!!error || undefined} />
        <FieldLabel htmlFor="agree-terms" className="text-xs leading-relaxed font-normal">
          <span>
            {consentCopy.checkoutLabel}（
            <Link href={routes.legal.terms} target="_blank" className="text-primary underline underline-offset-4">利用規約</Link>・
            <Link href={routes.legal.privacy} target="_blank" className="text-primary underline underline-offset-4">プライバシーポリシー</Link>）
          </span>
        </FieldLabel>
      </Field>
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}
