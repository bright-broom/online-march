import { z } from "zod";
import { inquiryCopy } from "@/config/inquiry";
import { inquiryTopic } from "@/db/schema/marketplace";

export const inquirySchema = z.object({
  topic: z.enum(inquiryTopic.enumValues, "お問い合わせの種類を選んでください"),
  name: z.string().trim().min(1, "お名前を入力してください").max(60, "60文字以内で入力してください"),
  email: z.string().trim().email("メールアドレスの形式で入力してください").max(120),
  body: z.string().trim().min(10, "内容を10文字以上で入力してください").max(inquiryCopy.bodyMax, `${inquiryCopy.bodyMax}文字以内で入力してください`),
  farmSlug: z.string().trim().max(120).optional().transform((v) => v || undefined),
  productSlug: z.string().trim().max(120).optional().transform((v) => v || undefined),
});

export const inquiryCloseSchema = z.object({
  id: z.uuid(),
  closed: z.boolean(),
  note: z.string().trim().max(1000).optional(),
});
