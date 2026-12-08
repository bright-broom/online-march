import { describe, expect, it } from "vitest";
import { sellerDisclosureCopy } from "@/config/seller";
import { missingSellerFields, sellerDisclosureRows, sellerNameOf, type SellerDisclosureInput } from "@/lib/seller-disclosure";

const complete: SellerDisclosureInput = {
  name: "七条農園",
  sellerName: "",
  representative: "七条 太郎",
  postalCode: "6560000",
  prefecture: "兵庫県",
  city: "南あわじ市",
  addressLine: "八木1-2-3",
  phone: "0799-11-2222",
  sellerEmail: "farm@example.jp",
  discloseOnRequest: false,
  leadTimeDays: 2,
  returnPolicyNote: "",
};
const value = (f: SellerDisclosureInput, key: string) => sellerDisclosureRows(f, "マルシェ").find((r) => r.key === key)?.value;

describe("生産者ごとの特定商取引法の表記", () => {
  it("そろっていれば足りない項目はない", () => {
    expect(missingSellerFields(complete)).toEqual([]);
  });

  it("代表者・住所・電話・メールのどれかが空なら「足りない」と返す（公開ページは準備中にする）", () => {
    expect(missingSellerFields({ ...complete, representative: " " })).toEqual(["representative"]);
    expect(missingSellerFields({ ...complete, addressLine: "" })).toEqual(["address"]);
    expect(missingSellerFields({ ...complete, postalCode: "" })).toEqual(["address"]);
    expect(missingSellerFields({ ...complete, phone: "" })).toEqual(["phone"]);
    expect(missingSellerFields({ ...complete, sellerEmail: "" })).toEqual(["email"]);
  });

  it("請求により開示を選んでも、運営が開示できるよう住所・電話の登録は必須", () => {
    expect(missingSellerFields({ ...complete, discloseOnRequest: true, phone: "" })).toEqual(["phone"]);
  });

  it("住所・電話は公開するときだけ表に出し、請求により開示なら決まった文言に置き換える", () => {
    expect(value(complete, "address")).toBe("〒656-0000 兵庫県南あわじ市八木1-2-3");
    expect(value(complete, "phone")).toBe("0799-11-2222");
    expect(value({ ...complete, postalCode: "656-0000" }, "address")).toBe("〒656-0000 兵庫県南あわじ市八木1-2-3");
    const hidden = { ...complete, discloseOnRequest: true };
    expect(value(hidden, "address")).toBe(sellerDisclosureCopy.discloseOnRequest);
    expect(value(hidden, "phone")).toBe(sellerDisclosureCopy.discloseOnRequest);
    expect(JSON.stringify(sellerDisclosureRows(hidden, "マルシェ"))).not.toContain("八木1-2-3");
    expect(JSON.stringify(sellerDisclosureRows(hidden, "マルシェ"))).not.toContain("0799-11-2222");
  });

  it("販売事業者名が空なら農園名、代理受領の文言にサイト名、引渡時期に出荷準備日数が入る", () => {
    expect(sellerNameOf(complete)).toBe("七条農園");
    expect(sellerNameOf({ ...complete, sellerName: " 七条ファーム合同会社 " })).toBe("七条ファーム合同会社");
    expect(value(complete, "receipt")).toContain("マルシェ");
    expect(value(complete, "delivery")).toContain("2日以内");
  });
});
