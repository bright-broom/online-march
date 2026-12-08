"use client";
import { CheckCircle2 } from "lucide-react";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/common/submit-button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { inquiryCopy, inquiryTopics } from "@/config/inquiry";
import type { InquiryTopic } from "@/db/schema/marketplace";
import { sendInquiry } from "@/server/actions/inquiries";

type Result = Awaited<ReturnType<typeof sendInquiry>>;

/** お問い合わせ・運営への報告・開示請求。対象（商品・生産者）はリンク元から渡される */
export function ContactForm({
  topic: initialTopic,
  target,
  defaults,
}: {
  topic: InquiryTopic;
  target: { farmSlug?: string; productSlug?: string; label?: string };
  defaults: { name: string; email: string };
}) {
  const [topic, setTopic] = useState<InquiryTopic>(initialTopic);
  const [state, action] = useActionState<Result | null, FormData>((prev, fd) => sendInquiry(prev, fd), null);
  const fe = (k: string) => (state && !state.ok ? state.fieldErrors?.[k]?.[0] : undefined);
  const needsTarget = inquiryTopics[topic].target;

  if (state?.ok) {
    return (
      <p role="status" className="flex items-start gap-2 rounded-2xl border px-5 py-4 text-sm leading-relaxed">
        <CheckCircle2 className="text-primary mt-0.5 size-4 shrink-0" />
        {inquiryCopy.sent}
      </p>
    );
  }

  return (
    <form action={action} className="max-w-xl">
      <input type="hidden" name="topic" value={topic} />
      {target.farmSlug && <input type="hidden" name="farmSlug" value={target.farmSlug} />}
      {target.productSlug && <input type="hidden" name="productSlug" value={target.productSlug} />}
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="topic">種類</FieldLabel>
          <Select value={topic} onValueChange={(v) => setTopic(v as InquiryTopic)}>
            <SelectTrigger id="topic" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(inquiryTopics) as InquiryTopic[]).map((t) => (
                <SelectItem key={t} value={t}>{inquiryTopics[t].label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>{inquiryTopics[topic].hint}</FieldDescription>
          {needsTarget && (
            <p className="text-sm">
              対象：{target.label ?? <span className="text-destructive">対象のページから開いてください</span>}
            </p>
          )}
        </Field>
        <div className="grid gap-6 sm:grid-cols-2">
          <Field data-invalid={!!fe("name")}>
            <FieldLabel htmlFor="name">お名前</FieldLabel>
            <Input id="name" name="name" defaultValue={defaults.name} maxLength={60} autoComplete="name" required />
            {fe("name") && <FieldError>{fe("name")}</FieldError>}
          </Field>
          <Field data-invalid={!!fe("email")}>
            <FieldLabel htmlFor="email">メールアドレス</FieldLabel>
            <Input id="email" name="email" type="email" defaultValue={defaults.email} maxLength={120} autoComplete="email" required />
            {fe("email") && <FieldError>{fe("email")}</FieldError>}
          </Field>
        </div>
        <Field data-invalid={!!fe("body")}>
          <FieldLabel htmlFor="body">内容</FieldLabel>
          <Textarea id="body" name="body" rows={7} maxLength={inquiryCopy.bodyMax} required />
          {fe("body") && <FieldError>{fe("body")}</FieldError>}
        </Field>
        {state && !state.ok && !state.fieldErrors && <p role="alert" className="text-destructive text-sm">{state.error}</p>}
        <div>
          <SubmitButton className="rounded-full">送信する</SubmitButton>
        </div>
      </FieldGroup>
    </form>
  );
}
