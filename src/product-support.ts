import type { Warranty } from "./domain.ts";

export type ProductIdentity = {
  model: string;
  brand: string;
  category: string;
};
export type ModelWarrantyPolicy = {
  title: string;
  years: number;
  source: string;
  checkedAt: string;
};
export type ProductSupport = {
  warrantyUrl?: string;
  serviceUrl?: string;
  serviceLabel?: string;
  partsUrl?: string;
  policy?: ModelWarrantyPolicy;
};

export const logitechCenter = {
  serviceUrl: "https://support.logi.com/hc/ko/articles/360023351173-내방센터-정보-한국",
  serviceLabel: "로지텍 A/S 센터 위치·이용 안내",
};
const sonyCenter = "https://www.sony.co.kr/scs/handler/Service-AsCenter?asa=Sa";
const sonyWarranty = "https://www.sony.co.kr/scs/handler/SCSWarranty-Start";
// Date of the manual check of the Korean product specifications, never the date the app opened.
const policyCheckedAt = "2026-12-02";
const logitechProducts = [
  {
    title: "MX Keys S",
    aliases: ["mxkeyss"],
    category: "keyboard",
    years: 1,
    source: "https://www.logitech.com/ko-kr/shop/p/mx-keys-s",
  },
  {
    title: "MX Keys Mini",
    aliases: ["mxkeysmini"],
    category: "keyboard",
    years: 1,
    source: "https://www.logitech.com/ko-kr/shop/p/mx-keys-mini.920-010512",
  },
  {
    title: "G435",
    aliases: ["g435", "g435lightspeed"],
    category: "audio",
    years: 2,
    source:
      "https://www.logitechg.com/ko-kr/shop/p/g435-wireless-bluetooth-gaming-headset",
  },
  {
    title: "PRO X 2",
    aliases: ["prox2", "prox2lightspeed"],
    category: "audio",
    years: 2,
    source:
      "https://www.logitechg.com/ko-kr/shop/p/pro-x-2-wireless-headset.981-001266",
  },
];
// Sony Korea links each headset to its own replacement part in the official self-repair guide.
const sonyParts: Record<string, string> = {
  wh1000xm6: "133637469",
  wh1000xm5: "113368333",
  wh1000xm4: "110525843",
  whch720n: "133239625",
  wf1000xm5: "132420791",
};

function modelKey(model: string, category: string, brandPrefix?: RegExp) {
  const categorySuffix =
    category === "keyboard"
      ? /(?:(?:무선|유선|유무선|기계식|게이밍)\s*)*(?:키보드|keyboard)$/i
      : /(?:무선\s*)?(?:게이밍\s*)?(?:헤드셋|헤드폰|이어폰|headset|headphones)$/i;
  const label = model.normalize("NFKC").trim();
  return (brandPrefix ? label.replace(brandPrefix, "") : label)
    .replace(categorySuffix, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "");
}

export function getProductSupport({
  model,
  category,
  brand,
}: ProductIdentity): ProductSupport {
  if (brand === "Logitech") {
    const key = modelKey(
      model,
      category,
      /^(?:logitech(?:\s+g(?=\s))?|로지텍(?:\s+g(?=\s))?)\s*/i,
    );
    const product = logitechProducts.find(
      (p) => p.category === category && p.aliases.includes(key),
    );
    if (!product) return { ...logitechCenter };
    return {
      warrantyUrl: product.source,
      ...logitechCenter,
      policy: {
        title: product.title,
        years: product.years,
        source: product.source,
        checkedAt: policyCheckedAt,
      },
    };
  }
  // Older device records store Sony as 기타. Only an exact known model can identify it.
  if ((brand === "기타" || brand === "Sony") && category === "audio") {
    const key = modelKey(model, category, /^(?:sony|소니)\s*/i);
    const productId = Object.hasOwn(sonyParts, key)
      ? sonyParts[key]
      : undefined;
    if (productId) {
      return {
        warrantyUrl: sonyWarranty,
        serviceUrl: sonyCenter,
        serviceLabel: "소니 A/S 센터 위치·이용 안내",
        partsUrl: `https://store.sony.co.kr/product-view/${productId}`,
      };
    }
  }
  if (
    category === "keyboard" &&
    (brand === "기타" || brand === "Keychron" || brand === "AULA")
  ) {
    // Short codes such as K8 and F75 also occur in unrelated product lines.
    // For legacy 기타 records, keep the maker on the printed model as evidence of identity.
    let key = modelKey(model, category);
    if (brand !== "기타" && !/^(keychron|키크론|aula|독거미)/u.test(key))
      key = brand.toLowerCase() + key;
    if (
      brand !== "AULA" &&
      /^(keychron|키크론)[kvqcbp]\d{1,3}(?:pro|max|he|ultra|프로|맥스)?$/u.test(
        key,
      )
    ) {
      return {
        warrantyUrl: "https://keychron.kr/as/",
        serviceUrl: "https://keychron.kr/as/",
        serviceLabel: "키크론 코리아 A/S 접수",
      };
    }
    if (
      brand !== "Keychron" &&
      /^(?:aula|독거미)+(?:[fs]\d{2,3}|neos75)(?:pro|max|he|프로|맥스)?$/u.test(
        key,
      )
    ) {
      return {
        serviceUrl: "https://www.aulastar.com/contact/",
        serviceLabel: "AULA 글로벌 제조사 문의",
      };
    }
  }
  return {};
}

type WarrantyInput = ProductIdentity & {
  country: string;
  condition: string;
  purchaseDate: string;
  purchaseDateUnknown?: boolean;
};
type CalendarHelpers = {
  isDate: (value: string) => boolean;
  addYears: (value: string, years: number) => string;
  today: () => string;
};

export function estimateProductWarranty(
  device: WarrantyInput,
  dates: CalendarHelpers,
): Warranty | undefined {
  if (
    device.country !== "대한민국" ||
    device.condition !== "new" ||
    device.purchaseDateUnknown ||
    !dates.isDate(device.purchaseDate) ||
    device.purchaseDate > dates.today()
  )
    return undefined;
  const policy = getProductSupport(device).policy;
  if (!policy) return undefined;
  return {
    item: "본체",
    state: "estimated",
    start: device.purchaseDate,
    expiry: dates.addYears(device.purchaseDate, policy.years),
    source: policy.source,
    checkedAt: policy.checkedAt,
    note: `국내 신품 ${policy.title}의 제한 하드웨어 보증 ${policy.years}년을 적용한 예상일입니다. 보증 대상과 실제 기한은 구매 증빙을 제시해 공식 A/S에서 확인해 주세요.`,
  };
}
