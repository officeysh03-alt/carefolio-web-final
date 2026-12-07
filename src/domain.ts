import { validateProfile, type DeviceProfile } from "./profile.ts";
import { receiptRows } from "./receipt-rows.ts";
import type { PaperReceiptDetails } from "./paper-receipt.ts";
import { estimateProductWarranty, logitechCenter } from "./product-support.ts";
import {
  parseReferencePrices,
  type ReferencePrice,
} from "./reference-prices.ts";

export type Category =
  | "phone"
  | "laptop"
  | "audio"
  | "keyboard"
  | "tablet"
  | "appliance"
  | "other";
export type Brand =
  | "Apple"
  | "Samsung"
  | "LG"
  | "Dell"
  | "HP"
  | "Logitech"
  | "기타";
export type Condition = "new" | "used" | "refurbished";
export type Warranty = {
  item: string;
  expiry?: string;
  start: string;
  state: "estimated" | "confirmed" | "needs-check";
  source: string;
  checkedAt: string;
  note: string;
  reconfirmationRequired?: boolean;
};
export type Receipt = {
  kind?: "receipt" | "order" | "label" | "manual";
  name: string;
  uri?: string;
  mime?: string;
  text?: string;
  paperDetails?: PaperReceiptDetails;
  createdAt: string;
};
export type ArchivedReceiptPhoto = Omit<Receipt, "paperDetails"> &
  PaperReceiptDetails & { id: string; uri: string };
export const MAX_PAPER_WARRANTY_MONTHS = 1200;
export type Repair = {
  id: string;
  date: string;
  part: string;
  cost: number;
  note: string;
  warrantyExpiry?: string;
};
export type CostComparison = {
  id: string;
  date: string;
  repair: number;
  breakdown?: { parts: number; service: number };
  replacement: number;
  resale: number;
  replacementType: "new" | "used";
  reason: string;
  source: string;
};
export type Device = {
  id: string;
  name: string;
  model: string;
  brand: Brand;
  category: Category;
  country: string;
  condition: Condition;
  purchaseDate: string;
  purchaseDateUnknown?: boolean;
  deliveryDate?: string;
  store: string;
  price: number;
  purchasePriceUnknown?: boolean;
  profile?: DeviceProfile;
  serial: string;
  warranty: Warranty[];
  receipt?: Receipt;
  repairs: Repair[];
  comparisons?: CostComparison[];
  demo?: boolean;
};
export type Settings = {
  reminders: boolean;
  leadDays: number[];
  notificationState: "off" | "scheduled" | "denied" | "web" | "error";
  notificationIds: string[];
};
export type AppData = {
  version: 1;
  devices: Device[];
  settings: Settings;
  seeded: boolean;
  referencePrices?: ReferencePrice[];
  receiptPhotos?: ArchivedReceiptPhoto[];
};
export const categories: Record<Category, string> = {
  phone: "스마트폰",
  laptop: "노트북",
  audio: "오디오",
  keyboard: "키보드",
  tablet: "태블릿",
  appliance: "생활가전",
  other: "기타",
};
export const brands: Brand[] = [
  "Apple",
  "Samsung",
  "LG",
  "Dell",
  "HP",
  "Logitech",
  "기타",
];
export const support: Record<
  Brand,
  { warranty: string; center: string; centerLabel: string; repair: string; label: string }
> = {
  Apple: {
    warranty: "https://checkcoverage.apple.com/?locale=ko_KR",
    center: "https://locate.apple.com/kr/ko/service",
    centerLabel: "Apple 공인 서비스 제공업체 찾기",
    repair: "https://support.apple.com/ko-kr/repair",
    label: "Apple 지원",
  },
  Samsung: {
    warranty: "https://www.samsungsvc.co.kr/info/fee?tab=assure",
    center: "https://www.samsungsvc.co.kr/reserve/reserveCenter",
    centerLabel: "삼성전자서비스 센터 방문 예약",
    repair: "https://www.samsungsvc.co.kr/info/fee",
    label: "삼성전자서비스",
  },
  LG: {
    warranty: "https://www.lge.co.kr/support/rates-warranty-guide",
    center: "https://www.lge.co.kr/support/find-service-center",
    centerLabel: "LG전자 서비스센터 찾기",
    repair: "https://www.lge.co.kr/support",
    label: "LG전자 고객지원",
  },
  Dell: {
    warranty: "https://www.dell.com/support/home/ko-kr?app=warranty",
    center: "https://www.dell.com/support/home/ko-kr",
    centerLabel: "Dell 제품 지원 안내",
    repair: "https://www.dell.com/support/home/ko-kr",
    label: "Dell 지원",
  },
  HP: {
    warranty: "https://support.hp.com/kr-ko/check-warranty",
    center: "https://support.hp.com/kr-ko/contact",
    centerLabel: "HP 고객지원 문의",
    repair: "https://support.hp.com/kr-ko",
    label: "HP 고객지원",
  },
  Logitech: {
    warranty: "https://www.logitech.com/ko-kr/tos/limited-hardware-warranty",
    center: logitechCenter.serviceUrl,
    centerLabel: logitechCenter.serviceLabel,
    repair: "https://www.logitech.com/ko-kr/support.html",
    label: "로지텍 고객지원",
  },
  기타: { warranty: "", center: "", centerLabel: "제조사 A/S 문의 안내", repair: "", label: "제조사에 직접 확인" },
};
export const defaultSettings: Settings = {
  reminders: false,
  leadDays: [30, 7],
  notificationState: "off",
  notificationIds: [],
};
// Policy pages were actually reviewed on this date; never advance it on launch.
export const WARRANTY_POLICY_CHECKED_AT = "2026-11-11";
function needsProductSpecificWarranty(model: string): boolean {
  return /watch|워치|smart\s*tag|스마트태그|airtag|에어태그|galaxy\s*(?:fit|ring)|갤럭시\s*(?:핏|링)|\b(?:case|cover|keyboard|charger)\b|케이스|커버|키보드|충전기/i.test(
    model,
  );
}
export function isRecognizedPhoneModel(brand: Brand, model: string): boolean {
  if (
    needsProductSpecificWarranty(model) ||
    /\b(?:watch|fit|ring|tag|case|cover)\b|워치|갤럭시\s*핏|반지|태그|케이스|커버/i.test(
      model,
    )
  )
    return false;
  if (brand === "Apple") return /iphone|아이폰/i.test(model);
  if (brand !== "Samsung") return false;
  return /(?:galaxy|갤럭시)\s*(?:[samf]\s*\d|z\s*(?:fold|flip|폴드|플립|\d)|note\s*\d|노트\s*\d|fold\s*\d|flip\s*\d|폴드\s*\d|플립\s*\d)|\bSM-[SAF]\d{3}/i.test(
    model,
  );
}
export function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function isDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    y >= 1900 &&
    y <= 2200 &&
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}
function dayNumber(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}
export function daysUntil(s?: string, now = today()) {
  return s && isDate(s) ? Math.round(dayNumber(s) - dayNumber(now)) : undefined;
}
export function addDays(s: string, n: number) {
  const date = new Date((dayNumber(s) + n) * 86400000);
  return date.toISOString().slice(0, 10);
}
export function addYears(s: string, n: number) {
  const [y, m, d] = s.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y + n, m, 0)).getUTCDate();
  return `${y + n}-${String(m).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}
export function displayDate(s?: string) {
  return s ? s.replaceAll("-", ".") : "확인 필요";
}
export function money(n: number) {
  return new Intl.NumberFormat("ko-KR").format(n);
}
export function parseWonInput(
  value: string,
  blankIsZero = false,
): number | undefined {
  const text = value.trim();
  if (!text) return blankIsZero ? 0 : undefined;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) return undefined;
  const number = Number(text.replaceAll(",", ""));
  return Number.isSafeInteger(number) && number >= 0 && number <= 1e10
    ? number
    : undefined;
}
export function displayPurchaseDate(
  device: Pick<Device, "purchaseDate" | "purchaseDateUnknown">,
) {
  return device.purchaseDateUnknown
    ? "알 수 없음"
    : displayDate(device.purchaseDate);
}
export function displayPurchasePrice(
  device: Pick<Device, "price" | "purchasePriceUnknown">,
) {
  return device.purchasePriceUnknown
    ? "알 수 없음"
    : `${money(device.price)}원`;
}
export function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
export function inferWarranty(
  device: Pick<
    Device,
    | "brand"
    | "category"
    | "country"
    | "condition"
    | "purchaseDate"
    | "purchaseDateUnknown"
    | "deliveryDate"
    | "model"
  >,
): Warranty[] {
  const {
    brand,
    category,
    country,
    condition,
    purchaseDate,
    deliveryDate,
    model,
  } = device;
  const start = device.purchaseDateUnknown
    ? ""
    : brand === "LG" && deliveryDate
      ? deliveryDate
      : purchaseDate;
  const base = {
    item: "본체",
    start,
    source:
      brand === "Apple"
        ? ((
            {
              phone: "https://support.apple.com/ko-kr/iphone/repair",
              tablet: "https://support.apple.com/ko-kr/ipad/repair",
              audio: "https://support.apple.com/ko-kr/airpods/repair",
              laptop:
                "https://www.apple.com/legal/warranty/products/warranty-korean.html",
            } as Partial<Record<Category, string>>
          )[category] ?? support[brand].warranty)
        : support[brand].warranty,
    checkedAt: WARRANTY_POLICY_CHECKED_AT,
    note: "개인·일반 사용의 제조 결함에 대한 기본 보증 추정입니다. 영업용·사용 환경·추가 보증 계약·고장 원인에 따라 달라지며 무상 수리를 보장하지 않아요.",
  };
  if (device.purchaseDateUnknown || !isDate(purchaseDate))
    return [
      {
        ...base,
        start: "",
        state: "needs-check",
        note: "구매일을 알 수 없어 예상 보증을 계산하지 않았어요. 영수증 또는 제조사 공식 조회로 확인해 주세요.",
      },
    ];
  if (country !== "대한민국" || condition !== "new" || !isDate(start))
    return [
      {
        ...base,
        state: "needs-check",
        note:
          country !== "대한민국"
            ? "해외 구매 제품은 모델과 구매 국가에 따라 국내 서비스가 달라집니다. 제조사에 확인해 주세요."
            : "중고·리퍼 제품은 최초 구매일과 별도 보증 조건을 확인해 주세요.",
      },
    ];
  if (!model.trim())
    return [
      {
        ...base,
        state: "needs-check",
        note: "모델별 보증 조건을 확인하려면 기기 상세에서 모델명을 추가해 주세요.",
      },
    ];
  let years: number | undefined;
  const modelBrand: Brand | undefined = /galaxy|갤럭시|\bSM-[A-Z]\d{3}/i.test(
    model,
  )
    ? "Samsung"
    : /iphone|아이폰|ipad|아이패드|macbook|맥북|airpods|에어팟/i.test(model)
      ? "Apple"
      : /\bLG\b|(?:^|[\s·])gram\b|그램/i.test(model)
        ? "LG"
        : undefined;
  if (modelBrand && brand !== modelBrand)
    return [
      {
        ...base,
        state: "needs-check",
        note: "모델명과 선택한 제조사가 맞는지 확인해 주세요. 다른 제조사의 보증 기간을 적용하지 않았어요.",
      },
    ];
  const knownFamily = isRecognizedPhoneModel(brand, model)
    ? "phone"
    : /galaxy\s*tab|갤럭시\s*탭|\bSM-X\d{3}|ipad|아이패드/i.test(model)
      ? "tablet"
      : /galaxy\s*book|갤럭시\s*북|macbook|맥북|\bgram\b|그램/i.test(model)
        ? "laptop"
        : /airpods|에어팟|galaxy\s*buds|갤럭시\s*버즈/i.test(model)
          ? "audio"
          : undefined;
  if (knownFamily && category !== knownFamily)
    return [
      {
        ...base,
        state: "needs-check",
        note: "모델명과 선택한 제품 종류가 맞는지 확인해 주세요. 다른 제품군의 보증 기간을 적용하지 않았어요.",
      },
    ];
  const modelPolicy = estimateProductWarranty(device, { isDate, addYears, today });
  if (modelPolicy) return [modelPolicy];
  if (needsProductSpecificWarranty(model))
    return [
      {
        ...base,
        state: "needs-check",
        note: "웨어러블·액세서리는 모델별 보증 조건을 확인해야 해요. 스마트폰·태블릿 등 다른 제품군의 보증 기간을 적용하지 않았어요.",
      },
    ];
  if (
    brand === "Apple" &&
    category === "phone" &&
    isRecognizedPhoneModel(brand, model)
  )
    years = 2;
  if (
    brand === "Apple" &&
    (category === "laptop" || category === "audio" || category === "tablet")
  )
    years = 1;
  if (
    brand === "Samsung" &&
    category === "phone" &&
    isRecognizedPhoneModel(brand, model)
  )
    years = 2;
  if (
    brand === "Samsung" &&
    category === "tablet" &&
    /galaxy\s*tab|갤럭시\s*탭|\bSM-X\d{3}/i.test(model)
  )
    years = purchaseDate >= "2026-01-01" ? 2 : 1;
  if (brand === "Samsung" && ["laptop", "audio"].includes(category)) years = 1;
  if (brand === "LG" && ["laptop", "audio"].includes(category)) years = 1;
  if (!years)
    return [
      {
        ...base,
        state: "needs-check",
        note:
          brand === "LG" && category === "appliance"
            ? "생활가전은 제품 종류·모델·부품에 따라 보증 기간이 달라 일괄 계산하지 않았어요. 제조사에서 공식 만료일을 확인해 주세요."
            : "모델별 공식 만료일을 확인한 뒤 직접 등록해 주세요.",
      },
    ];
  const result: Warranty[] = [
    { ...base, state: "estimated", expiry: addYears(start, years) },
  ];
  if (category === "phone" || (brand === "Samsung" && category === "tablet"))
    result.push({
      ...base,
      item: "배터리",
      state: "estimated",
      expiry: addYears(start, 1),
      note: "배터리는 본체와 보증 기간이 다릅니다. 정상적인 소모·마모는 보증 대상에서 제외될 수 있어요.",
    });
  return result;
}
export function warrantiesAfterEdit(
  previous: Device | undefined,
  next: Parameters<typeof inferWarranty>[0],
): Warranty[] {
  if (!previous) return inferWarranty(next);
  const materialChange =
    (
      [
        "brand",
        "category",
        "country",
        "condition",
        "purchaseDate",
        "deliveryDate",
        "model",
      ] as const
    ).some((key) => previous[key] !== next[key]) ||
    Boolean(previous.purchaseDateUnknown) !== Boolean(next.purchaseDateUnknown);
  if (!materialChange) return previous.warranty;
  const preserved = previous.warranty
    .filter((w) => w.state === "confirmed" || w.reconfirmationRequired)
    .map(
      (w): Warranty =>
        materialChange
          ? {
              ...w,
              state: "needs-check",
              reconfirmationRequired: true,
              note: w.reconfirmationRequired
                ? w.note
                : `구매·제품 조건이 바뀌어 이전 공식 확인 기록을 보존했어요. 제조사에서 다시 확인해 주세요. ${w.note}`,
            }
          : w,
    );
  return [
    ...preserved,
    ...inferWarranty(next).filter(
      (w) => !preserved.some((p) => p.item === w.item),
    ),
  ];
}
/** Retire the old blanket LG-appliance estimate without touching official dates. */
export function migrateLegacyEstimates(data: AppData): AppData {
  return {
    ...data,
    devices: data.devices.map((device) =>
      device.brand === "LG" && device.category === "appliance"
        ? {
            ...device,
            warranty: device.warranty.map((w) =>
              w.state === "estimated" &&
              w.checkedAt === "2026-10-12" &&
              w.source === support.LG.warranty &&
              w.note ===
                "일반적인 제조 결함 기준의 예상 날짜입니다. 모델·사용 용도·고장 원인에 따라 달라질 수 있어요."
                ? {
                    ...w,
                    state: "needs-check" as const,
                    expiry: undefined,
                    note: `이전 자동 추정 만료일 ${w.expiry ?? "미기록"}은 생활가전 공통 1년 규칙으로 계산한 값입니다. 제품별 보증이 달라 공식 확인이 필요해요.`,
                  }
                : w,
            ),
          }
        : device,
    ),
  };
}
export function warrantyStatus(device: Device, now = today()) {
  const main = device.warranty.find((w) => w.item === "본체");
  const days = daysUntil(main?.expiry, now);
  if (!main || main.state === "needs-check" || days === undefined)
    return {
      key: "check",
      label: "확인 필요",
      days: undefined,
      color: "#927034",
    };
  if (days < 0)
    return { key: "expired", label: "보증 만료", days, color: "#7E8797" };
  if (days <= 30)
    return { key: "soon", label: "만료 임박", days, color: "#BE791C" };
  return {
    key: "active",
    label: main.state === "confirmed" ? "보증 확인" : "보증 기간 내",
    days,
    color: "#27886D",
  };
}
type ReceiptDateAndItems = {
  purchaseDate?: string;
  warnings?: string[];
  multipleItems?: true;
};
export function readReceiptDateAndItems(
  lines: readonly string[],
): ReceiptDateAndItems {
  const result: ReceiptDateAndItems = {};
  const datePattern =
    /^(20\d{2})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})(?!\d)(?:일)?/;
  const standaloneDate =
    /^20\d{2}[.\-/년]\s*\d{1,2}[.\-/월]\s*\d{1,2}(?:일)?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?\s*$/;
  const purchaseDateLabel =
    /(?:(?:구\s*매|결\s*제|주\s*문|거\s*래|승\s*인)\s*(?:일(?:시|자)?|날짜)|(?:purchase|order|payment|transaction)\s*date)[ \t]*(?:[:：][ \t]*|(?=\d)|$)/i;
  const initialDateLabel = new RegExp("^" + purchaseDateLabel.source, "i");
  const nextDateLabel = new RegExp(
    "[ \\t]+(?=" + purchaseDateLabel.source + ")",
    "i",
  );
  const explicitPurchaseLines = lines.flatMap((line, index) => {
    if (!initialDateLabel.test(line)) return [];
    const next = lines[index + 1] ?? "";
    // Some OCR engines join two labelled rows. Keep each labelled value.
    return line.split(nextDateLabel).map((part) => {
      const value = part.replace(initialDateLabel, "").trim();
      return !value && standaloneDate.test(next) ? next : value;
    });
  });
  // A bare receipt timestamp is valid. A date in a coupon row, or on a
  // separate OCR line directly underneath its label, is not purchase evidence.
  const unrelatedDateLabel =
    /쿠폰|기한|기간|만료|유효|제조|생산|배송|출고|보증|수리|갱신|coupon|valid|deadline|manufactur|delivery|shipping|warranty|expir|renewal|repair|[:：]\s*$/i;
  const dateLines = explicitPurchaseLines.length
    ? explicitPurchaseLines
    : lines.filter(
        (line, index) =>
          standaloneDate.test(line) &&
          !unrelatedDateLabel.test(lines[index - 1] ?? ""),
      );
  const purchaseDates = new Set<string>();
  for (const line of dateLines) {
    const match = line.match(datePattern);
    if (!match) continue;
    const date = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
    if (isDate(date)) purchaseDates.add(date);
  }
  if (purchaseDates.size === 1) {
    [result.purchaseDate] = purchaseDates;
  } else if (purchaseDates.size > 1) {
    result.warnings = [
      "서로 다른 구매일이 있어 자동 입력하지 않았어요. 원문에서 해당 기기의 구매일을 확인해 입력하거나 ‘구매일 모름’을 선택해 주세요.",
    ];
  } else if (explicitPurchaseLines.length) {
    result.warnings = [
      "구매일을 확실히 읽지 못해 다른 날짜로 대체하지 않았어요. 구매 증빙에서 확인하거나 ‘구매일 모름’을 선택해 주세요.",
    ];
  }
  const productLines = lines.filter((line) =>
    /^(상품명|제품명|제품|상품)[:：]/i.test(line.replace(/\s/g, "")),
  );
  const modelLines = lines.filter((line) =>
    /^(모델명|model)[:：]/i.test(line.replace(/\s/g, "")),
  );
  const multipleItems =
    productLines.length > 1 ||
    modelLines.length > 1 ||
    lines.some((line) => {
      const quantity =
        line.match(
          /(?:총\s*)?(?:수\s*량|quantity|qty|상품\s*수|품목\s*수)\s*[:：]?\s*([\d,]+)/i,
        ) ?? line.match(/총\s*([\d,]+)\s*(?:개|종|건|품목)/);
      return quantity ? Number(quantity[1].replaceAll(",", "")) > 1 : false;
    }) ||
    productLines.some((line) => {
      const quantity = line.match(/(?:\(|\s)(\d+)\s*개\s*\)?\s*$/);
      return quantity ? Number(quantity[1]) > 1 : false;
    });
  if (multipleItems) result.multipleItems = true;
  return result;
}
type ParsedReceipt = ReceiptDateAndItems & {
  price?: number;
  store?: string;
  name?: string;
};
export function parseReceipt(input: string | readonly string[]): ParsedReceipt {
  const lines = (typeof input === "string" ? receiptRows(input) : input).filter(
    Boolean,
  );
  const result: ParsedReceipt = readReceiptDateAndItems(lines);
  if (result.multipleItems) {
    result.warnings = [
      ...(result.warnings ?? []),
      "여러 품목 또는 수량이 감지되어 상품명과 전체 결제금액을 자동 입력하지 않았어요. 등록할 기기의 이름·모델·개별 금액을 원문과 확인해 입력해 주세요.",
    ];
  } else {
    // Match labels at the start of a row. In particular SUBTOTAL, VAT and
    // discount rows must never become a total via an unanchored /total/ match.
    const labelPattern = (labels: string[]) =>
      new RegExp(
        `^(?:${labels.map((label) => [...label].join("[ \\t]*")).join("|")})[ \\t]*[:：]?[ \\t]*(.*)$`,
        "i",
      );
    const paidPattern = labelPattern([
      "최종결제금액",
      "최종결제액",
      "최종결제",
      "총결제금액",
      "총결제액",
      "총결제",
      "실제결제금액",
      "실제결제액",
      "실제결제",
      "실결제금액",
      "실결제액",
      "실결제",
      "결제금액",
      "amountpaid",
    ]);
    const totalPattern = labelPattern([
      "총합계",
      "총금액",
      "합계",
      "grandtotal",
      "total",
    ]);
    const values = (pattern: RegExp, excludeNonPaymentRows = false) =>
      lines.flatMap((line) => {
        if (
          excludeNonPaymentRows &&
          /sub[ -]?total|소계|부가세|면세|\bvat\b|\btax\b|할인|쿠폰|\bdiscount\b|\bcoupon\b/i.test(
            line,
          )
        )
          return [];
        const match = line.match(pattern);
        return match ? [match[1].trim()] : [];
      });
    const amount = (value: string) => {
      // Keep spaces inside the numeric token invalid: removing them could
      // silently turn ambiguous OCR such as "9 0" into a different amount.
      const match = value.match(
        /^(?:(?:₩|KRW)[ \t]*)?([\d,]+)[ \t]*(?:원|KRW|₩)?$/i,
      );
      if (
        !match ||
        (match[1].includes(",") && !/^\d{1,3}(,\d{3})+$/.test(match[1]))
      )
        return undefined;
      const valueInWon = Number(match[1].replaceAll(",", ""));
      return Number.isSafeInteger(valueInWon) &&
        valueInWon > 0 &&
        valueInWon < 1e10
        ? valueInWon
        : undefined;
    };
    const paid = values(paidPattern);
    const totals = values(totalPattern, true);
    const monetaryWarning = (message: string) => {
      result.warnings = [...(result.warnings ?? []), message];
    };
    const currencies = lines.flatMap((line) => {
      const match = line.match(
        /^(?:currency(?:[ \t]*code)?|통화(?:[ \t]*(?:코드|단위))?|결제[ \t]*통화)[ \t]*(?:[:：][ \t]*|[ \t]+)(.*)$/i,
      );
      return match
        ? [
            match[1]
              .trim()
              .toUpperCase()
              .replace(/[()\s]/g, ""),
          ]
        : [];
    });
    const explicitNonWonCurrency = currencies.some(
      (currency) =>
        !/^(?:KRW|₩|원|WON|KOREANWON|한국원|대한민국원)+$/.test(currency),
    );
    if ((paid.length || totals.length) && explicitNonWonCurrency) {
      monetaryWarning(
        "표시된 통화가 원화로 확인되지 않아 금액을 원 단위로 자동 입력하지 않았어요. 통화와 실제 결제금액을 직접 확인해 주세요.",
      );
    } else if (paid.length) {
      const parsed = paid.map(amount);
      if (parsed.some((value) => value === undefined))
        monetaryWarning(
          "실제 결제금액을 확실히 읽지 못해 금액을 자동 입력하지 않았어요. 합계 대신 결제한 금액을 원문과 확인해 주세요.",
        );
      else if (new Set(parsed).size > 1)
        monetaryWarning(
          "서로 다른 결제금액이 있어 금액을 자동 입력하지 않았어요. 등록할 제품의 실제 결제금액을 확인해 주세요.",
        );
      else result.price = parsed[0];
    } else if (totals.length) {
      const discounted = lines.some(
        (line) =>
          !/^(?:상품명|제품명|상품|제품|모델명|구매처|판매처|store|product|model)[ \t]*[:：]/i.test(
            line,
          ) && /할인|쿠폰|discount|coupon/i.test(line),
      );
      const parsed = totals.map(amount);
      if (discounted)
        monetaryWarning(
          "할인·쿠폰 내역이 있어 합계만으로 실제 결제금액을 알 수 없어요. 결제한 금액을 직접 확인해 입력해 주세요.",
        );
      else if (
        parsed.some((value) => value === undefined) ||
        new Set(parsed).size > 1
      )
        monetaryWarning(
          "합계 금액을 확실히 읽지 못해 자동 입력하지 않았어요. 원문에서 실제 결제금액을 확인해 주세요.",
        );
      else result.price = parsed[0];
    }
  }
  const store = lines.find((l) =>
    /^(구매처|판매처|상호|판매자|매장|store)[:：]/i.test(l.replace(/\s/g, "")),
  );
  const name = lines.find((l) =>
    /^(상품명|제품명|제품|상품|모델명|model)[:：]/i.test(l.replace(/\s/g, "")),
  );
  if (store) result.store = store.split(/[:：]/).slice(1).join(":").trim();
  if (name && !result.multipleItems)
    result.name = name.split(/[:：]/).slice(1).join(":").trim();
  return result;
}
export function validateDevice(d: Omit<Device, "id" | "warranty" | "repairs">) {
  if (
    (d.purchaseDateUnknown !== undefined &&
      typeof d.purchaseDateUnknown !== "boolean") ||
    (d.purchasePriceUnknown !== undefined &&
      typeof d.purchasePriceUnknown !== "boolean")
  )
    return "구매일·금액 확인 상태가 올바르지 않습니다.";
  if (!d.name.trim()) return "내 기기 이름을 입력해 주세요.";
  if (d.purchaseDateUnknown ? d.purchaseDate !== "" : !isDate(d.purchaseDate))
    return "구매일을 YYYY-MM-DD 형식으로 입력해 주세요.";
  if (!d.purchaseDateUnknown && d.purchaseDate > today())
    return "구매일은 오늘 이후로 입력할 수 없어요.";
  if (
    (d.deliveryDate !== undefined && typeof d.deliveryDate !== "string") ||
    (d.deliveryDate &&
      (!isDate(d.deliveryDate) ||
        (!d.purchaseDateUnknown && d.deliveryDate < d.purchaseDate) ||
        d.deliveryDate > today()))
  )
    return "배송일은 구매일부터 오늘 사이의 날짜로 입력해 주세요.";
  if (
    d.purchasePriceUnknown
      ? d.price !== 0
      : !Number.isFinite(d.price) || d.price < 0 || d.price > 1e10
  )
    return "구매 금액을 올바르게 입력해 주세요.";
  return undefined;
}
function demoTemplates(now: string): Device[] {
  const records: Array<
    Partial<Device> & Pick<Device, "name" | "model" | "brand" | "category">
  > = [
    {
      name: "iPhone 15 Pro",
      model: "iPhone 15 Pro · A3102",
      brand: "Apple",
      category: "phone",
      purchaseDate: addYears(addDays(now, 184), -2),
      store: "Apple Store",
      price: 1550000,
    },
    {
      name: "Galaxy Book4 Pro",
      model: "Galaxy Book4 Pro · NT940XGK",
      brand: "Samsung",
      category: "laptop",
      purchaseDate: addYears(addDays(now, 18), -1),
      store: "삼성닷컴",
      price: 1890000,
    },
    {
      name: "AirPods Pro 2",
      model: "AirPods Pro 2 · A3047",
      brand: "Apple",
      category: "audio",
      purchaseDate: addYears(addDays(now, 245), -1),
      store: "Apple Store",
      price: 349000,
    },
    {
      name: "LG gram 17",
      model: "LG gram · 17Z90SP",
      brand: "LG",
      category: "laptop",
      purchaseDate: addYears(addDays(now, -42), -1),
      store: "LG전자 온라인몰",
      price: 2190000,
    },
  ];
  return records.map((r, i) => {
    const d: Device = {
      id: "",
      country: "대한민국",
      condition: "new",
      serial: "",
      purchaseDate: now,
      store: "",
      price: 0,
      repairs: [],
      warranty: [],
      demo: true,
      ...r,
    };
    d.warranty = inferWarranty(d);
    if (i < 3)
      d.receipt = {
        name: "온라인 영수증.txt",
        text: `구매처: ${d.store}\n상품명: ${d.name}\n구매일: ${d.purchaseDate}\n결제 금액: ${money(d.price)}원\n\n시연을 위한 샘플 영수증입니다.`,
        createdAt: now,
      };
    return d;
  });
}
export function makeDemo(now = today()): Device[] {
  return demoTemplates(now).map((device) => ({
    ...device,
    id: `demo-${now}-${uid()}`,
  }));
}
export function reminderEvents(
  devices: Device[],
  leadDays: number[],
  now = today(),
) {
  return devices
    .filter((d) => !d.demo)
    .flatMap((d) =>
      coverageItems(d).flatMap((w) =>
        w.expiry && w.state !== "needs-check"
          ? leadDays
              .map((lead) => ({
                deviceId: d.id,
                id: `${d.id}-${w.key}-${lead}`,
                title: `${d.name} ${w.item} 보증 확인`,
                body: `예상 보증 만료 ${lead}일 전입니다. 공식 보증 상태를 확인해 주세요.`,
                date: addDays(w.expiry!, -lead),
              }))
              .filter((e) => e.date >= now)
          : [],
      ),
    );
}
export function coverageItems(d: Device) {
  return [
    ...d.warranty.map((w) => ({ ...w, key: `purchase-${w.item}` })),
    ...d.repairs
      .filter((r) => r.warrantyExpiry)
      .map((r) => ({
        key: `repair-${r.id}`,
        item: `수리 후 · ${r.part}`,
        start: r.date,
        expiry: r.warrantyExpiry,
        state: "confirmed" as const,
        source: "",
        checkedAt: r.date,
        note: "수리 내역에서 사용자가 확인하고 입력한 보증 날짜입니다.",
      })),
  ];
}
export function normalizeCountry(value: string) {
  const trimmed = value.trim();
  return /^(한국|대한민국|kr|kor|korea|south korea|republic of korea)$/i.test(
    trimmed,
  )
    ? "대한민국"
    : trimmed;
}
export function validateComparison(c: CostComparison) {
  return (
    !!c &&
    typeof c === "object" &&
    typeof c.id === "string" &&
    c.id.trim().length > 0 &&
    isDate(c.date) &&
    c.date <= today() &&
    [c.repair, c.replacement, c.resale].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e10,
    ) &&
    ["new", "used"].includes(c.replacementType) &&
    (c.breakdown === undefined ||
      (c.breakdown !== null &&
        [c.breakdown.parts, c.breakdown.service].every(
          (n) => Number.isSafeInteger(n) && n >= 0,
        ) &&
        c.breakdown.parts + c.breakdown.service === c.repair)) &&
    typeof c.reason === "string" &&
    typeof c.source === "string"
  );
}
function recordContent<T extends { id: string }>({ id: _id, ...record }: T) {
  return JSON.stringify(record, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}
export function replacementImpact<T extends { id: string }>(
  current: T[],
  incoming: T[],
) {
  const byId = new Map(incoming.map((item) => [item.id, item]));
  let removed = 0;
  let changed = 0;
  for (const item of current) {
    const next = byId.get(item.id);
    if (!next) removed++;
    else if (recordContent(item) !== recordContent(next)) changed++;
  }
  return { removed, changed };
}
function mergeRecords<T extends { id: string }>(current: T[], incoming: T[]) {
  const devices = [...current];
  const fingerprint = (value: string) => {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++)
      hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16);
  };
  const byId = new Map(devices.map((device) => [device.id, device]));
  let added = 0,
    skipped = 0,
    conflicts = 0;
  for (const device of incoming) {
    const existing = byId.get(device.id);
    const incomingContent = recordContent(device);
    if (existing && recordContent(existing) === incomingContent) {
      skipped++;
      continue;
    }
    let restored = device;
    if (existing) {
      const baseId = `restore-${device.id}-${fingerprint(incomingContent)}`;
      let id = baseId;
      let suffix = 1;
      // A hash collision must preserve both records rather than hide one.
      while (byId.has(id) && recordContent(byId.get(id)!) !== incomingContent)
        id = `${baseId}-${suffix++}`;
      if (byId.has(id)) {
        skipped++;
        continue;
      }
      restored = { ...device, id };
    }
    devices.push(restored);
    byId.set(restored.id, restored);
    if (existing) conflicts++;
    added++;
  }
  return { records: devices, added, skipped, conflicts };
}
function demoCreationDay(device: Device) {
  if (device.demo !== true) return undefined;
  const dated = /^demo-(\d{4}-\d{2}-\d{2})-[a-z0-9]+-[a-z0-9]*$/.exec(device.id);
  if (dated) return isDate(dated[1]) ? dated[1] : undefined;

  // Old sample IDs contain the creation timestamp but not the browser's timezone.
  const legacy = /^demo-([a-z0-9]{7,9})-[a-z0-9]{0,8}$/.exec(device.id);
  if (!legacy) return undefined;
  const timestamp = new Date(parseInt(legacy[1], 36));
  const receiptDay = device.receipt?.createdAt;
  if (receiptDay) {
    const utcDay = timestamp.toISOString().slice(0, 10);
    if (!isDate(receiptDay) || Math.abs(dayNumber(receiptDay) - dayNumber(utcDay)) > 1)
      return undefined;
    return receiptDay;
  }
  return today(timestamp);
}

export function mergeBackup(current: AppData, incoming: AppData) {
  const templates = new Map<string, Map<string, string>>();
  function pristineDemoModel(device: Device) {
    const day = demoCreationDay(device);
    if (!day || !isDate(day)) return undefined;
    let byModel = templates.get(day);
    if (!byModel) {
      byModel = new Map(demoTemplates(day).map((d) => [d.model, recordContent(d)]));
      templates.set(day, byModel);
    }
    // An edited sample must follow the same lossless merge rules as a personal device.
    if (byModel.get(device.model) === recordContent(device)) return device.model;
    return undefined;
  }
  const seen = new Set(current.devices.map(pristineDemoModel));
  const incomingDevices = incoming.devices.filter((device) => {
    const model = pristineDemoModel(device);
    if (!model) return true;
    if (seen.has(model)) return false;
    seen.add(model);
    return true;
  });
  const { records: devices, ...counts } = mergeRecords(
    current.devices,
    incomingDevices,
  );
  const prices = mergeRecords(
    current.referencePrices ?? [],
    incoming.referencePrices ?? [],
  );
  const photos = mergeRecords(
    current.receiptPhotos ?? [],
    incoming.receiptPhotos ?? [],
  );
  return {
    data: {
      ...current,
      devices,
      ...(current.referencePrices || incoming.referencePrices
        ? { referencePrices: prices.records }
        : {}),
      ...(current.receiptPhotos || incoming.receiptPhotos
        ? { receiptPhotos: photos.records }
        : {}),
    },
    ...counts,
    skipped: counts.skipped + incoming.devices.length - incomingDevices.length,
    pricesAdded: prices.added,
    pricesSkipped: prices.skipped,
    photosAdded: photos.added,
    photosSkipped: photos.skipped,
  };
}
export function calendarContent(
  devices: Device[],
  leadDays: number[],
  now = today(),
  stamp = new Date(),
) {
  const escape = (s: string) =>
    s
      .replaceAll("\\", "\\\\")
      .replace(/\r\n?|\n/g, "\\n")
      .replaceAll(",", "\\,")
      .replaceAll(";", "\\;");
  const events = reminderEvents(devices, leadDays, now);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Carefolio//Warranty reminders//KO",
    "CALSCALE:GREGORIAN",
  ];
  for (const e of events)
    lines.push(
      "BEGIN:VEVENT",
      `UID:${escape(e.id)}@carefolio`,
      `DTSTAMP:${stamp
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, "")}`,
      `DTSTART;VALUE=DATE:${e.date.replaceAll("-", "")}`,
      `DTEND;VALUE=DATE:${addDays(e.date, 1).replaceAll("-", "")}`,
      `SUMMARY:${escape(e.title)}`,
      `DESCRIPTION:${escape(e.body)}`,
      "END:VEVENT",
    );
  lines.push("END:VCALENDAR");
  const encoder = new TextEncoder();
  const folded = lines.map((line) => {
    let result = "",
      part = "",
      length = 0;
    for (const char of line) {
      const bytes = encoder.encode(char).length;
      if (length + bytes > 75) {
        result += part + "\r\n";
        part = " ";
        length = 1;
      }
      part += char;
      length += bytes;
    }
    return result + part;
  });
  return { count: events.length, content: folded.join("\r\n") + "\r\n" };
}
export function compareCosts(
  repair: number,
  replacement: number,
  resale: number,
) {
  const net = replacement - resale;
  return {
    net,
    saving: Math.abs(net - repair),
    choice: repair <= net ? ("repair" as const) : ("replace" as const),
    ratio: net > 0 ? Math.min(100, Math.round((repair / net) * 100)) : 100,
  };
}
// Browser uploads are JPEG/PNG/WebP. A portable native backup may also carry
// an iOS HEIC/HEIF original, which can still be downloaded on other platforms.
function validArchivedImage(uri: string, mime?: string) {
  const match = /^data:(image\/(?:jpeg|png|webp|heic|heif));base64,/.exec(uri);
  if (!match || (mime !== undefined && mime !== match[1])) return false;
  const payload = uri.slice(match[0].length).replace(/[\r\n]/g, "");
  if (!payload || payload.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload))
    return false;
  // RFC 4648 requires unused bits in a padded final quartet to be zero.
  if (payload.endsWith("==")) return /[AQgw]==$/.test(payload);
  if (payload.endsWith("=")) return /[AEIMQUYcgkosw048]=$/.test(payload);
  return true;
}
function validPaperDetails(details: PaperReceiptDetails) {
  const { productName, purchaseDate, warrantyMonths } = details;
  return (
    (productName === undefined ||
      (typeof productName === "string" && !!productName.trim())) &&
    (purchaseDate === undefined ||
      (typeof purchaseDate === "string" && isDate(purchaseDate))) &&
    (warrantyMonths === undefined ||
      (Number.isInteger(warrantyMonths) &&
        warrantyMonths >= 1 &&
        warrantyMonths <= MAX_PAPER_WARRANTY_MONTHS))
  );
}
function validAttachmentSource({ uri, mime, kind, paperDetails }: Receipt) {
  if (paperDetails !== undefined) {
    return (
      !!paperDetails &&
      typeof paperDetails === "object" &&
      !Array.isArray(paperDetails) &&
      Object.keys(paperDetails).every((key) =>
        ["productName", "purchaseDate", "warrantyMonths"].includes(key),
      ) &&
      validPaperDetails(paperDetails) &&
      (kind === undefined || kind === "receipt") &&
      typeof uri === "string" &&
      validArchivedImage(uri, mime)
    );
  }
  return (
    uri === undefined ||
    (typeof uri === "string" &&
      /^data:(?:image\/(?:jpeg|png|webp|heic|heif)|application\/pdf);base64,[A-Za-z0-9+/=\r\n]+$/.test(
        uri,
      ))
  );
}
export function validateBackup(input: unknown): AppData {
  if (!input || typeof input !== "object")
    throw new Error("올바른 백업 파일이 아닙니다.");
  const data = input as AppData;
  if (Array.isArray(data.devices) && data.devices.length > 2000)
    throw new Error(
      "기기는 최대 2,000대까지 보관할 수 있어요. 병합할 기록 수를 확인해 주세요. 기존 기록은 유지됩니다.",
    );
  const androidBackup = data as AppData & { market?: unknown };
  if (
    androidBackup.market !== undefined ||
    (Array.isArray(data.devices) &&
      data.devices.some(
        (device) =>
          device &&
          typeof device === "object" &&
          (device as Device & { intakeAudit?: unknown }).intakeAudit !==
            undefined,
      ))
  )
    throw new Error(
      "Android 전용 가격 자료·입력 확인 이력이 포함된 백업입니다. 데이터 손실을 막기 위해 웹에서 가져오지 않았어요. Android 앱에서 복원해 주세요.",
    );
  if (
    data.version !== 1 ||
    !Array.isArray(data.devices) ||
    data.devices.length > 2000 ||
    !data.settings ||
    typeof data.settings !== "object" ||
    Array.isArray(data.settings)
  )
    throw new Error("지원하지 않는 백업 형식입니다.");
  const ids = new Set<string>();
  const referencePrices =
    data.referencePrices === undefined
      ? undefined
      : parseReferencePrices(data.referencePrices);
  const photos = data.receiptPhotos;
  if (photos !== undefined) {
    const photoIds = new Set<string>();
    if (!Array.isArray(photos))
      throw new Error("사진 보관함 형식이 올바르지 않습니다.");
    for (const photo of photos) {
      if (
        !photo ||
        typeof photo.id !== "string" ||
        !photo.id.trim() ||
        photoIds.has(photo.id) ||
        typeof photo.name !== "string" ||
        !photo.name.trim() ||
        typeof photo.createdAt !== "string" ||
        !isDate(photo.createdAt) ||
        (photo.kind !== undefined && photo.kind !== "receipt") ||
        (photo.text !== undefined && typeof photo.text !== "string") ||
        typeof photo.uri !== "string" ||
        !validArchivedImage(photo.uri, photo.mime) ||
        !validPaperDetails(photo)
      ) {
        throw new Error("보관한 영수증 사진 또는 구매 정보의 형식이 올바르지 않습니다.");
      }
      photoIds.add(photo.id);
    }
  }
  for (const d of data.devices) {
    if (
      !d ||
      typeof d.id !== "string" ||
      !d.id.trim() ||
      ids.has(d.id) ||
      typeof d.name !== "string" ||
      typeof d.model !== "string" ||
      !brands.includes(d.brand) ||
      !Object.hasOwn(categories, d.category) ||
      !["new", "used", "refurbished"].includes(d.condition) ||
      typeof d.country !== "string" ||
      typeof d.store !== "string" ||
      typeof d.serial !== "string" ||
      validateDevice(d) ||
      (d.profile !== undefined && !validateProfile(d.profile)) ||
      (d.demo !== undefined && typeof d.demo !== "boolean") ||
      !Array.isArray(d.warranty) ||
      !Array.isArray(d.repairs)
    )
      throw new Error("기기 데이터에 오류가 있습니다.");
    ids.add(d.id);
    if (
      new Set(d.warranty.map((w) => w?.item)).size !== d.warranty.length ||
      new Set(d.repairs.map((r) => r?.id)).size !== d.repairs.length
    )
      throw new Error("중복된 보증 또는 수리 기록이 있습니다.");
    for (const w of d.warranty)
      if (
        !w ||
        typeof w.item !== "string" ||
        !["estimated", "confirmed", "needs-check"].includes(w.state) ||
        typeof w.source !== "string" ||
        (w.source !== "" && !/^https:\/\//.test(w.source)) ||
        (!isDate(w.start) &&
          !(
            d.purchaseDateUnknown &&
            w.start === "" &&
            w.state === "needs-check" &&
            !w.expiry
          )) ||
        (d.purchaseDateUnknown && w.state === "estimated") ||
        (w.reconfirmationRequired !== undefined &&
          typeof w.reconfirmationRequired !== "boolean") ||
        (w.reconfirmationRequired &&
          (w.state !== "needs-check" || !isDate(w.start))) ||
        (w.expiry !== undefined && typeof w.expiry !== "string") ||
        (w.expiry && (!isDate(w.expiry) || w.expiry < w.start)) ||
        typeof w.note !== "string" ||
        !isDate(w.checkedAt)
      )
        throw new Error("보증 데이터에 오류가 있습니다.");
    for (const r of d.repairs)
      if (
        !r ||
        typeof r.id !== "string" ||
        !r.id.trim() ||
        typeof r.part !== "string" ||
        typeof r.note !== "string" ||
        !isDate(r.date) ||
        !Number.isFinite(r.cost) ||
        r.cost < 0 ||
        (!d.purchaseDateUnknown && r.date < d.purchaseDate) ||
        r.date > today() ||
        (r.warrantyExpiry !== undefined &&
          typeof r.warrantyExpiry !== "string") ||
        (r.warrantyExpiry &&
          (!isDate(r.warrantyExpiry) || r.warrantyExpiry < r.date))
      )
        throw new Error("수리 이력에 오류가 있습니다.");
    if (
      d.comparisons !== undefined &&
      (!Array.isArray(d.comparisons) ||
        new Set(d.comparisons.map((c) => c?.id)).size !==
          d.comparisons.length ||
        d.comparisons.some((c) => !validateComparison(c)))
    )
      throw new Error("비용 비교 기록에 오류가 있습니다.");
    if (
      d.receipt &&
      (typeof d.receipt.name !== "string" ||
        (d.receipt.kind !== undefined &&
          !["receipt", "order", "label", "manual"].includes(d.receipt.kind)) ||
        (d.receipt.text !== undefined && typeof d.receipt.text !== "string") ||
        !validAttachmentSource(d.receipt))
    )
      throw new Error("백업 첨부 파일 형식이 올바르지 않습니다.");
  }
  return migrateLegacyEstimates({
    version: 1,
    devices: data.devices,
    ...(referencePrices ? { referencePrices } : {}),
    ...(photos ? { receiptPhotos: photos } : {}),
    seeded: !!data.seeded,
    settings: {
      ...defaultSettings,
      leadDays: normalizeLeadDays(data.settings.leadDays),
    },
  });
}
export function normalizeLeadDays(value: unknown) {
  const days = Array.isArray(value)
    ? [...new Set(value.filter((n) => [30, 7, 1].includes(n)))]
    : [];
  return days.length ? days.sort((a, b) => b - a) : [30, 7];
}
