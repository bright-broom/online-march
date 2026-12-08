import { sellerDisclosureCopy as copy } from "@/config/seller";

/** 表記に使う農園の値（queries/catalog.ts#getFarmSellerDisclosure が返す） */
export type SellerDisclosureInput = {
  name: string;
  sellerName: string;
  representative: string;
  postalCode: string;
  prefecture: string;
  city: string;
  addressLine: string;
  phone: string;
  sellerEmail: string;
  discloseOnRequest: boolean;
  leadTimeDays: number;
  returnPolicyNote: string;
};

export type SellerDisclosureField = "representative" | "address" | "phone" | "email";

const formatPostal = (p: string) => {
  const d = p.replace(/\D/g, ""); // 入力は7桁（validators/farmer.ts）、デモデータはハイフン入り
  return d.length === 7 ? `〒${d.slice(0, 3)}-${d.slice(3)}` : "";
};

/**
 * 表記がそろっているか。住所・電話を載せない（請求により開示）場合でも、開示できるように運営は値を持っている必要がある。
 * そろっていない農園は公開ページで「準備中」と出し、生産者画面と本番公開チェックで知らせる。
 */
export function missingSellerFields(f: SellerDisclosureInput): SellerDisclosureField[] {
  const missing: SellerDisclosureField[] = [];
  if (!f.representative.trim()) missing.push("representative");
  if (!f.postalCode || !f.addressLine.trim()) missing.push("address");
  if (!f.phone.trim()) missing.push("phone");
  if (!f.sellerEmail.trim()) missing.push("email");
  return missing;
}

/** 販売事業者名。空なら農園名 */
export const sellerNameOf = (f: Pick<SellerDisclosureInput, "name" | "sellerName">) => f.sellerName.trim() || f.name;

/**
 * 表の行（見出しと本文）。お支払い方法・キャンセル方針の本文はサイト共通なので、ページ側で差し込む（key で判別）。
 * 住所・電話は discloseOnRequest なら載せない。
 */
export function sellerDisclosureRows(f: SellerDisclosureInput, platformName: string) {
  const L = copy.labels;
  const address = `${formatPostal(f.postalCode)} ${f.prefecture}${f.city}${f.addressLine}`.trim();
  return [
    { key: "seller", label: L.seller, value: sellerNameOf(f) },
    { key: "representative", label: L.representative, value: f.representative },
    { key: "address", label: L.address, value: f.discloseOnRequest ? copy.discloseOnRequest : address },
    { key: "phone", label: L.phone, value: f.discloseOnRequest ? copy.discloseOnRequest : f.phone },
    { key: "email", label: L.email, value: f.sellerEmail },
    { key: "price", label: L.price, value: copy.price },
    { key: "otherFees", label: L.otherFees, value: copy.otherFees },
    { key: "paymentMethod", label: L.paymentMethod, value: "" },
    { key: "paymentTiming", label: L.paymentTiming, value: copy.paymentTiming },
    { key: "delivery", label: L.delivery, value: copy.delivery.replace("{leadTimeDays}", String(f.leadTimeDays)) },
    { key: "returns", label: L.returns, value: f.returnPolicyNote.trim() },
    { key: "receipt", label: L.receipt, value: copy.receipt.replace("{platform}", platformName) },
  ] as const;
}
