import { parseReceipt, type Brand } from "./domain.ts";
import { receiptRows } from "./receipt-rows.ts";

export type InputMethod = "receipt" | "order" | "label" | "manual";
export type IntakeFields = {
  name?: string;
  model?: string;
  purchaseDate?: string;
  price?: number;
  store?: string;
  serial?: string;
};
export type NormalizedIntake = {
  method: InputMethod;
  fields: IntakeFields;
  suggestedBrand?: Brand;
  warnings: string[];
  requiresReview: true;
};

const productLabels = new Set([
  "상품명",
  "제품명",
  "제품",
  "상품",
  "product",
  "productname",
]);
const modelLabels = new Set([
  "모델명",
  "모델번호",
  "모델",
  "model",
  "modelname",
  "modelno",
  "modelno.",
  "modelnumber",
]);
const serialLabels = new Set([
  "일련번호",
  "시리얼",
  "시리얼번호",
  "serial",
  "serialnumber",
  "serialno",
  "serialno.",
  "s/n",
]);
const keyOf = (value: string) => value.replace(/\s/g, "").toLowerCase();

// Label photos and copied invoices can lose the colon or wrap the value.
// Only an explicit model heading may supply a loose model candidate. Never
// consume another field, a serial/order number or an arbitrary next line.
function normalizeModelRows(rows: string[]): string[] {
  const result: string[] = [];
  const heading = /^(?:모델\s*(?:명|번호)|model\s*(?:name|number|no\.?)?)(?=\s|:|$)(.*)$/i;
  const validCandidate = (value: string) =>
    /^[\p{L}\p{N}][\p{L}\p{N} ._()+-]{1,99}$/u.test(value) &&
    !/^(?:일련번호|시리얼|구매|결제|주문|제조사|브랜드|상품명|제품명|단가|수량|전화|주소|serial|s\/n|brand|manufacturer|product|date|order|model|qty|price|total)(?:\s|$)/i.test(value) &&
    !/\d{9,}|\b20\d{2}[-.]\d{1,2}[-.]\d{1,2}\b/.test(value) &&
    (/[a-z]/i.test(value) && /\d/.test(value) || /^MX\s+Keys\s+(?:S|Mini)$/i.test(value));
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const match = heading.exec(row);
    if (!match) { result.push(row); continue; }
    const rest = match[1].trim();
    if (rest.startsWith(":") && rest.length > 1) { result.push(row); continue; }
    const candidate = rest && rest !== ":" ? rest : rows[i + 1] ?? "";
    if (validCandidate(candidate)) {
      result.push(`모델명: ${candidate}`);
      if (!rest || rest === ":") i++;
    } else {
      // Preserve empty model labels so duplicate or conflicting fields stay
      // ambiguous rather than silently selecting a later entry.
      result.push("모델명:");
    }
  }
  return result;
}
const manufacturerLabels = new Set([
  "제조사",
  "제조업체",
  "브랜드",
  "manufacturer",
  "brand",
]);
const brandNames: Record<string, Brand> = {
  apple: "Apple",
  애플: "Apple",
  samsung: "Samsung",
  삼성: "Samsung",
  삼성전자: "Samsung",
  lg: "LG",
  lg전자: "LG",
  lgelectronics: "LG",
  엘지: "LG",
  엘지전자: "LG",
  dell: "Dell",
  델: "Dell",
  hp: "HP",
  logitech: "Logitech",
  로지텍: "Logitech",
};

function suggestBrand(
  manufacturers: string[],
  product: string,
): Brand | undefined {
  if (manufacturers.length) {
    const recognized = manufacturers.map((value) => {
      const key = keyOf(value);
      return Object.hasOwn(brandNames, key) ? brandNames[key] : "기타";
    });
    return recognized.every((value) => value === recognized[0])
      ? recognized[0]
      : "기타";
  }
  if (/(?:^|[^a-z0-9])logitech(?![a-z])|로지텍/i.test(product))
    return "Logitech";
  if (/(?:^|[^a-z0-9])galaxy|갤럭시/i.test(product)) return "Samsung";
  if (
    /(?:^|[^a-z0-9])(?:lg(?:gram)?|gram(?:pro)?)(?![a-z])|엘지|그램/i.test(
      product,
    )
  )
    return "LG";
  if (/(?:^|[^a-z0-9])(?:iphone|airpods|macbook|ipad)|아이폰/i.test(product))
    return "Apple";
  return undefined;
}

/** Produce editable candidates only. Product-label text never supplies purchase facts. */
export function normalizeIntake(
  text: string,
  method: InputMethod,
): NormalizedIntake {
  if (typeof text !== "string" || text.length > 30000)
    throw new Error("입력 원문은 30,000자 이하로 보내 주세요.");
  if (!["receipt", "order", "label", "manual"].includes(method))
    throw new Error("지원하지 않는 입력 방법입니다.");
  const normalized = text
    .normalize("NFKC")
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "");
  if (normalized.length > 30000)
    throw new Error("정리한 입력 원문은 30,000자 이하로 보내 주세요.");

  const rows = normalizeModelRows(
    method === "label"
      ? normalized.split("\n").map((line) => line.trim()).filter(Boolean)
      : receiptRows(normalized),
  );
  const labels = rows.flatMap((line) => {
    const match = line.match(/^([^:]+):[ \t]*(.*)$/);
    return match ? [{ key: keyOf(match[1]), value: match[2].trim() }] : [];
  });
  const valuesFor = (allowed: Set<string>) =>
    labels
      .filter((entry) => allowed.has(entry.key))
      .map((entry) => entry.value);
  const names = valuesFor(productLabels);
  const models = valuesFor(modelLabels);
  const serials = valuesFor(serialLabels);
  const meaningful = (value: string | undefined) => {
    if (
      !value ||
      /^(?:[-–—]+|없음|미상|미입력|미확인|모름|정보\s*없음|알\s*수\s*없음|unknown|n\/?a)$/i.test(value)
    )
      return undefined;
    const nested = value.match(/^([^:]+):/);
    if (
      nested &&
      [productLabels, modelLabels, serialLabels].some((allowed) =>
        allowed.has(keyOf(nested[1])),
      )
    )
      return undefined;
    return value;
  };

  const parsed = parseReceipt(rows);
  const warnings = [...(parsed.warnings ?? [])];
  const multiple =
    parsed.multipleItems === true || names.length > 1 || models.length > 1;
  if (multiple && !parsed.multipleItems)
    warnings.push(
      "여러 상품명이나 모델명이 있어 기기와 개별 금액을 정할 수 없어요. 이름·모델·일련번호·개별 금액을 원문과 대조해 직접 입력해 주세요.",
    );

  const fields: IntakeFields = {};
  if (method !== "label") {
    if (parsed.purchaseDate) fields.purchaseDate = parsed.purchaseDate;
    if (parsed.store?.trim()) fields.store = parsed.store;
    if (!multiple && parsed.price !== undefined) fields.price = parsed.price;
  }
  if (!multiple) {
    const name = meaningful(names[0]);
    const model = meaningful(models[0]);
    const serial = serials.length === 1 ? meaningful(serials[0]) : undefined;
    if (name) fields.name = name;
    if (model) fields.model = model;
    if (serial) fields.serial = serial;
  }
  if (serials.length > 1)
    warnings.push(
      "일련번호가 여러 개 있어 자동 입력하지 않았어요. 등록할 기기의 번호를 직접 확인해 주세요.",
    );
  if (method === "label")
    warnings.push(
      "제품 라벨에서는 구매일·구매 금액·구매처를 가져오지 않아요. 구매 증빙을 확인하거나 모르는 정보는 ‘알 수 없음’으로 남겨 주세요.",
    );

  const suggestedBrand = multiple
    ? undefined
    : suggestBrand(
        valuesFor(manufacturerLabels).filter(Boolean),
        `${fields.name ?? ""} ${fields.model ?? ""}`,
      );
  return { method, fields, suggestedBrand, warnings, requiresReview: true };
}
