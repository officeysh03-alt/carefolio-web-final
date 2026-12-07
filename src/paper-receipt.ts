import {
  inferWarranty,
  isDate,
  MAX_PAPER_WARRANTY_MONTHS,
  readReceiptDateAndItems,
  today,
  type Receipt,
} from "./domain.ts";
import { nonDeviceProductReason } from "./receipt-eligibility.ts";

export type PaperReceiptDetails = {
  productName?: string;
  purchaseDate?: string;
  warrantyMonths?: number;
};

export { MAX_PAPER_WARRANTY_MONTHS };

/** A second scan can fill gaps but must keep the user's corrections and term. */
export function mergePaperReceiptDetails(
  saved: PaperReceiptDetails | undefined,
  found: PaperReceiptDetails,
): PaperReceiptDetails {
  return {
    productName: saved?.productName ?? found.productName,
    purchaseDate: saved?.purchaseDate ?? found.purchaseDate,
    warrantyMonths: saved?.warrantyMonths,
  };
}

export function isPaperReceipt(receipt?: Receipt): boolean {
  if (!receipt?.uri || (receipt.kind && receipt.kind !== "receipt"))
    return false;
  if (receipt.uri.startsWith("data:"))
    return /^data:image\//i.test(receipt.uri);
  return receipt.mime
    ? /^image\//i.test(receipt.mime)
    : /\.(?:jpe?g|png|webp|heic|heif)$/i.test(receipt.uri);
}

const nameLabel =
  /^(?:상\s*품(?:\s*명)?|제\s*품(?:\s*명)?|품\s*(?:목\s*)?명|product(?:\s*name)?)(?:\s*[:：]\s*|\s+|$)(.*)$/i;
const columnHeader =
  /^(?:상품명|제품명|품명|품목명|상품코드|상품내역|품목내역).*(?:수량|단가|금액|가격)/;
const stopRow =
  /^(?:합계|소계|과세|면세|부가세|부가가치세|총액|총합계|총결제|결제|카드|현금|할인)/;

// Prefer a labelled name. For column-based receipts accept a single, complete
// item line only. An unreadable second line must not select the first item.
function readProduct(rows: string[]): string | undefined {
  const labels = rows.flatMap((row, i) => {
    if (columnHeader.test(row.replace(/\s/g, ""))) return [];
    const match = nameLabel.exec(row);
    if (!match) return [];
    const value = (match[1] || rows[i + 1] || "").trim();
    return [value];
  });
  if (labels.length) {
    if (labels.length !== 1) return undefined;
    const value = labels[0];
    if (
      !/[\p{L}]/u.test(value) ||
      /[:：]|^(?:없음|미상|unknown|n\/a)$/i.test(value) ||
      /^(?:구매일|거래일|수량|단가|금액|구매처|판매처|합계|결제|모델명|일련번호|카드번호|승인번호|사업자|전화번호|고객명|연락처|회원번호)/.test(
        value.replace(/\s/g, ""),
      )
    )
      return undefined;
    return value;
  }
  const header = rows.findIndex((row) =>
    columnHeader.test(row.replace(/\s/g, "")),
  );
  if (header === -1) return undefined;
  const headings = rows[header].replace(/\s/g, "");
  const quantity = headings.indexOf("수량");
  const unitPrice = headings.indexOf("단가");
  // Use the printed column order, not a number inferred from the item name.
  const quantityFirst = quantity >= 0 && (unitPrice < 0 || quantity < unitPrice);
  const items: string[] = [];
  for (let index = header + 1; index < rows.length; index++) {
    const row = rows[index];
    if (stopRow.test(row.replace(/\s/g, ""))) break;
    if (/^[-=*_·\s]+$/.test(row)) continue;
    const item = quantityFirst
      ? row.match(unitPrice >= 0
          ? /^(?:\d+[.)]\s*)?(.+?)\s+1\s+[\d,.]+(?:원)?\s+[\d,.]+(?:원)?$/
          : /^(?:\d+[.)]\s*)?(.+?)\s+1\s+[\d,.]+(?:원)?$/)
      : row.match(/^(?:\d+[.)]\s*)?(.+?)\s+[\d,.]+(?:원)?\s+1(?:\s+[\d,.]+(?:원)?)?$/);
    if (item && /[\p{L}]/u.test(item[1])) {
      items.push(item[1].trim());
    } else {
      // Some tills put the product on its own row followed by unit price,
      // quantity and total. Require all three, and exactly one unit.
      const unitRow = /^단가\s*[:：]?\s*[\d,.]+(?:원)?\s+1\s+[\d,.]+(?:원)?$/.test(rows[index + 1] ?? "");
      if (!unitRow || !/[\p{L}]/u.test(row) || /[:：]/.test(row)) return undefined;
      items.push(row);
      index++;
    }
    if (items.length > 1) return undefined;
  }
  return items[0];
}

export function inspectPaperReceipt(text: string): {
  details: PaperReceiptDetails;
  issue?: string;
} {
  if (!text) return { details: {} };
  if (text.length > 30000)
    return {
      details: {},
      issue: "영수증 원문이 30,000자를 넘었어요. 사진을 확인해 직접 입력해 주세요.",
    };
  const rows = text
    .normalize("NFKC")
    .split(/\r\n?|\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  // Normalize POS transaction labels, weekday and till/time suffixes. Retain
  // coupon, issue and warranty labels so the shared date parser excludes them.
  const terminalDates = new Set<string>();
  const dateRows = rows.map((line, index) => {
    // A bare "일자" is ambiguous. Only use it directly under a sales receipt
    // header with a full transaction date and clock.
    if (/^(?:판매|구매|거래)영수증$/.test((rows[index - 1] ?? "").replace(/\s/g, ""))) {
      const sale = /^일자\s*[:：]?\s*(20\d{2}[./-]\d{1,2}[./-]\d{1,2})\s+(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.exec(line);
      if (sale) return `구매일: ${sale[1]}`;
    }
    // A bracketed till ID and a full clock identify this POS transaction row.
    // Thermal OCR can read a date separator as a comma or the divider as '~'.
    const terminalStamp = line.match(
      /^\[\s*(?:POS|포스)\s*\d+(?:-\d*)?\s*\]\s*~*\s*(20\d{2})[./,-](\d{2})[./,-](\d{2})\s+([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/i,
    );
    const previous = rows[index - 1] ?? "";
    if (terminalStamp &&
        !/쿠폰|제조|생산|만료|보증|유효|기한|배송|출고|수리|coupon|expir|manufactur|delivery|shipping|repair/i.test(previous)) {
      const [, year, month, day, hour, minute] = terminalStamp;
      const date = `${year}-${month}-${day}`;
      if (isDate(date)) {
        terminalDates.add(date);
        return `${date} ${hour}:${minute}`;
      }
    }
    return line
      .replace(
        /^[[(]?\s*((?:거래|구매|결제|승인)\s*(?:일시|일자|일)|판매\s*(?:일시|일자|일)|일시)\s*[\])]?\s*[:：]?\s*/,
        "구매일: ",
      )
      .replace(
        /^(구매일:\s*|)(20\d{2}[-./]\s*\d{1,2}[-./]\s*\d{1,2})\s*(?:\([월화수목금토일]\)\s*)?(\d{1,2}:\d{2}(?::\d{2})?)(?:\s+(?:POS|포스|거래번호|전표번호)\b.*)?$/i,
        "$1$2 $3",
      );
  });
  const parsed = readReceiptDateAndItems(dateRows);
  const details: PaperReceiptDetails = {};
  if (
    parsed.purchaseDate && parsed.purchaseDate <= today() &&
    (!terminalDates.size || (terminalDates.size === 1 && terminalDates.has(parsed.purchaseDate)))
  )
    details.purchaseDate = parsed.purchaseDate;
  if (!parsed.multipleItems) {
    const name = readProduct(rows);
    const issue = nonDeviceProductReason(name);
    if (issue) return { details, issue };
    if (name && name.length <= 160) details.productName = name;
  }
  return { details };
}

export function extractPaperReceipt(text: string): PaperReceiptDetails {
  return inspectPaperReceipt(text).details;
}

/** Calendar-month anniversary, clamped to the last day of the target month. */
export function paperWarrantyExpiry({
  purchaseDate,
  warrantyMonths,
}: PaperReceiptDetails): string | undefined {
  if (
    !purchaseDate ||
    !isDate(purchaseDate) ||
    purchaseDate > today() ||
    !warrantyMonths ||
    !Number.isInteger(warrantyMonths) ||
    warrantyMonths < 1 ||
    warrantyMonths > MAX_PAPER_WARRANTY_MONTHS
  )
    return undefined;
  const [year, month, day] = purchaseDate.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + warrantyMonths, 0));
  lastDay.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return lastDay.toISOString().slice(0, 10);
}

export function paperWarrantyEstimate(
  details: PaperReceiptDetails,
): { expiry: string; basis: "period" | "policy" } | undefined {
  if (details.warrantyMonths !== undefined) {
    const expiry = paperWarrantyExpiry(details);
    return expiry ? { expiry, basis: "period" } : undefined;
  }
  const model = details.productName?.trim() ?? "";
  const purchaseDate = details.purchaseDate;
  if (
    !purchaseDate ||
    !isDate(purchaseDate) ||
    purchaseDate > today() ||
    purchaseDate < "2020-01-01"
  )
    return undefined;
  // Full-line matching keeps accessory, service and second-hand item names out.
  // Only these explicit handset families use the existing Korean new-device rule.
  const iphone =
    /^(?:(?:애플|apple)\s*)?(?:아이폰|iphone)\s*(?:1[2-7])(?:\s*(?:pro\s*max|프로\s*맥스|pro|프로|mini|미니|plus|플러스|e))?(?:\s+\d+(?:GB|TB))?$/i;
  const galaxy =
    /^(?:(?:삼성(?:전자)?|samsung)\s*)?(?:갤럭시|galaxy)\s*S2[0-6](?:\s*(?:ultra|울트라|plus|플러스|\+|FE))?(?:\s+\d+(?:GB|TB))?$/i;
  const brand = iphone.test(model)
    ? "Apple"
    : galaxy.test(model)
      ? "Samsung"
      : undefined;
  // Use the same already-sourced Korean new-product policies as device
  // registration, but require an explicit maker and exact supported name.
  const logitech = /^(?:로지텍|logitech)\s+(?:MX\s+Keys\s+(?:S|Mini)(?:\s+(?:무선\s*)?키보드)?|(?:G435|PRO X 2)(?:\s+LIGHTSPEED)?(?:\s+(?:무선\s*)?(?:게이밍\s*)?헤드셋)?)$/i.test(model);
  if (!brand && !logitech) return undefined;
  const main = inferWarranty({
    brand: brand ?? "Logitech",
    model,
    category: brand ? "phone" : /MX\s+Keys/i.test(model) ? "keyboard" : "audio",
    country: "대한민국",
    condition: "new",
    purchaseDate,
  }).find((w) => w.item === "본체" && w.state === "estimated");
  return main?.expiry ? { expiry: main.expiry, basis: "policy" } : undefined;
}
