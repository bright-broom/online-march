import type { Metadata } from "next";
import { connection } from "next/server";
import { InquiryList } from "@/components/admin/inquiries/inquiry-list";
import { PageHeader } from "@/components/dashboard/page-header";
import { routes } from "@/config/nav";
import { requireRole } from "@/server/auth/guards";
import { getAdminInquiries } from "@/server/queries/admin";

export const metadata: Metadata = { title: "お問い合わせ" };

export default async function AdminInquiriesPage() {
  await requireRole("admin", routes.admin.inquiries);
  await connection();
  const rows = await getAdminInquiries();
  const open = rows.filter((r) => r.status === "open").length;
  return (
    <>
      <PageHeader
        title="お問い合わせ"
        description={`未対応 ${open}件。お問い合わせ・商品や生産者の報告・販売者情報の開示請求が届きます。開示請求は生産者に確認のうえ、請求者にメールで伝えてください。`}
      />
      <InquiryList rows={rows} />
    </>
  );
}
