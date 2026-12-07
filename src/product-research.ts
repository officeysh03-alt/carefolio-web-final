import { addYears, isDate, isRecognizedPhoneModel, type Device, type Warranty } from "./domain.ts";
import { normalizeIntake, type IntakeFields } from "./intake.ts";
import { getProductSupport } from "./product-support.ts";
import { isPaperReceipt } from "./paper-receipt.ts";
import {
  airPodsPro2Model,
  refreshCatalogForDevice,
  type DeviceCatalog,
} from "./product-catalog.ts";

export type ResearchItem = Pick<
  Device,
  "name" | "model" | "brand" | "category"
> & { storageGB?: number };
export const marketKinds = ["used", "parts", "alternatives"] as const;
export type MarketKind = (typeof marketKinds)[number];

/** Search links use only the validated research identity, not a receipt or nickname. */
export function domesticSearchQuery(item: ResearchItem, kind: MarketKind) {
  const brand = item.brand === "기타" ? "" : item.brand;
  const model = item.model.trim();
  const identity = brand && !model.toLowerCase().includes(brand.toLowerCase())
    ? `${brand} ${model}` : model;
  const category: Record<Device["category"], string> = {
    keyboard: "키보드", audio: "오디오", phone: "스마트폰", laptop: "노트북",
    tablet: "태블릿", appliance: "가전", other: "",
  };
  const capacity = item.storageGB && !/\d+\s*(GB|TB)\b/i.test(model) ? `${item.storageGB}GB` : "";
  const purpose = kind === "used" ? "중고 거래 가격" : kind === "parts" ? "호환 교체 부품 가격" : "동급 대체 제품 비교";
  return [identity, category[item.category], capacity, purpose].filter(Boolean).join(" ");
}
type Listing = {
  title: string;
  price: number;
  currency: string;
  url: string;
  source: string;
};
type MarketResult = {
  status: "ok" | "unavailable" | "unconfigured";
  offers: Listing[];
  fetchedAt: string | null;
  attemptedAt?: string;
  provider?: "era";
  primaryStatus?: "unconfigured" | "unavailable";
};
export type CurrentPolicy = {
  years: number;
  source: string;
  checkedAt: string;
};
export type Research = {
  market: Record<MarketKind, MarketResult>;
  domestic: DeviceCatalog;
  storeOffline: boolean;
  policy?: CurrentPolicy;
  policyOffline: boolean;
};

// Retain only a model field or a recognized model name. Never use the device nickname
// or forward free-form receipt text, identifiers, images or order information.
export function researchItem(d: Device): ResearchItem | undefined {
  let model = d.model.trim();
  let brand = d.brand,
    category = d.category;
  if (
    !model &&
    d.receipt?.text &&
    d.receipt.kind !== "manual" &&
    !isPaperReceipt(d.receipt)
  ) {
    try {
      const intake = normalizeIntake(
        d.receipt.text,
        d.receipt.kind === "label" ? "label" : "order",
      );
      const printed = knownReceiptModel(intake.fields.name || "");
      model =
        intake.fields.model?.trim() ||
        printed?.model ||
        partNumberInProduct(intake.fields.name || "") ||
        "";
      if (printed && category === "other") category = printed.category;
      if (brand === "기타" && intake.suggestedBrand)
        brand = intake.suggestedBrand;
    } catch {
      return undefined;
    }
  }
  if (
    model.length < 2 ||
    model.length > 100 ||
    model.toLowerCase() === d.serial?.trim().toLowerCase() ||
    /[@:\/\\\r\n]|\d{9,}|(?:01[016789]-\d{3,4}-\d{4})|주문번호|일련번호|시리얼/i.test(
      model,
    )
  )
    return undefined;
  return {
    model,
    name: model,
    brand,
    category,
    storageGB: d.profile?.storageGB,
  };
}

// An unfamiliar electronic product may still print a single model code in its
// name. Use only that code for market search, never the surrounding text.
function partNumberInProduct(name: string) {
  if (
    !/키보드|헤드셋|헤드폰|노트북|모니터|keyboard|headphones?|headset|laptop|monitor/i.test(
      name,
    ) ||
    /호환|케이스|키캡|패드|커버|부품|교체|용품|일련번호|주문번호|시리얼|serial|order|compatible|replacement|bundle|묶음|세트|전용|\d+[A-Z]?용|\bfor\b/i.test(
      name,
    )
  )
    return undefined;
  const candidates = name.match(
    /\b[A-Z]{1,7}[-]?[0-9]{2,5}[A-Z]{0,4}(?:-[A-Z0-9]{1,5})?\b/gi,
  );
  return candidates?.length === 1 ? candidates[0] : undefined;
}

// Only an unambiguous whole-product line may supply a missing model. Keep variant
// words (for Mac, combo, etc.) out of matches with different coverage or parts.
export function knownReceiptModel(
  name: string,
): { model: string; category: Device["category"] } | undefined {
  const airPods = airPodsPro2Model(name);
  if (airPods) return { model: airPods, category: "audio" };
  const clean = name
    .normalize("NFKC")
    .trim()
    .replace(/^(?:로지텍|Logitech|소니|Sony)\s+/i, "")
    .replace(
      /\s+(?:무선\s*)?(?:게이밍\s*)?(?:키보드|헤드폰|헤드셋|이어폰|keyboard|headphones?|headset)$/i,
      "",
    )
    .trim();
  if (
    /^(?:키크론|Keychron)\s+(?:(?:[BKQV]\d{1,2})(?:\s+(?:Pro|Max|HE))?|(?:레모키|Lemokey)\s+X3)$/i.test(
      clean,
    )
  )
    return {
      model: clean.replace(/^키크론/i, "Keychron"),
      category: "keyboard",
    };
  if (/^(?:독거미|AULA)\s*F(?:75|87|99)(?:\s+Pro)?$/i.test(clean))
    return {
      model: clean.replace(/^(?:독거미|AULA)\s*/i, "AULA "),
      category: "keyboard",
    };
  if (
    /^(?:MX\s+Keys\s+(?:S|Mini)|(?:Dell\s+)?KB7221Wt|F(?:75|87|99)(?:\s+Pro)?)$/i.test(
      clean,
    )
  )
    return { model: clean, category: "keyboard" };
  if (
    /^(?:G435(?:\s+LIGHTSPEED)?|PRO X 2(?:\s+LIGHTSPEED)?|W[HF]-?1000XM[456]|WH-?CH720N)$/i.test(
      clean,
    )
  )
    return { model: clean, category: "audio" };
  return undefined;
}

// A model printed in its own field is also usable for category lookup, even
// when the product name doesn't repeat a generic word such as "keyboard".
export function registrationProduct(
  fields: Pick<IntakeFields, "name" | "model">,
  previous?: Pick<Device, "model" | "category">,
): Pick<Device, "model" | "category"> {
  const product = `${fields.name ?? ""} ${fields.model ?? ""}`;
  const printed = knownReceiptModel(fields.model || fields.name || "");
  let category = previous?.category ?? "other";
  if (/keyboard|키보드/i.test(product)) category = "keyboard";
  else if (/headset|헤드셋|헤드폰|headphones|airpods|에어팟|버즈|buds/i.test(product)) category = "audio";
  else if (/book|노트북|gram|그램/i.test(product)) category = "laptop";
  else if (/ipad|tab|태블릿/i.test(product)) category = "tablet";
  else if (isRecognizedPhoneModel(/galaxy|갤럭시|SM-[SAF]\d/i.test(product) ? "Samsung" : "Apple", product)) category = "phone";
  else if (printed) category = printed.category;
  return { model: fields.model ?? printed?.model ?? previous?.model ?? "", category };
}

export function researchKey(d: ResearchItem) {
  return JSON.stringify([
    d.brand,
    d.category,
    d.model.trim().toLowerCase(),
    d.storageGB,
  ]);
}
const ttl = 30 * 60 * 1000;
type Cached = { when: number; result: Research };
const cache = new Map<string, Cached>();
const inflight = new Map<string, Promise<Research>>();
export function cachedResearch(d: ResearchItem) {
  return cache.get(researchKey(d))?.result;
}

const unavailable: MarketResult = {
  status: "unavailable",
  offers: [],
  fetchedAt: null,
};
async function remote(path: string, query: URLSearchParams) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  try {
    const response = await fetch("/.netlify/functions/" + path + "?" + query, {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!response.headers.get("content-type")?.includes("application/json"))
      return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
function validListing(offer: Listing) {
  return (
    offer &&
    typeof offer.title === "string" &&
    offer.title.trim() &&
    Number.isFinite(offer.price) &&
    offer.price > 0 &&
    /^[A-Z]{3}$/.test(offer.currency) &&
    typeof offer.url === "string" &&
    offer.url.startsWith("https://") &&
    typeof offer.source === "string"
  );
}
async function loadMarket(
  params: URLSearchParams,
  kind: MarketKind,
  previous?: MarketResult,
): Promise<MarketResult> {
  const query = new URLSearchParams(params);
  query.set("kind", kind);
  const data = await remote("market-lookup", query);
  const attemptedAt = new Date().toISOString();
  const provider = data?.provider === "era" ? "era" : undefined;
  const primaryStatus = data?.primaryStatus === "unconfigured" || data?.primaryStatus === "unavailable"
    ? data.primaryStatus : undefined;
  if (data?.status === "ok" && Array.isArray(data.offers))
    return {
      status: "ok",
      offers: data.offers.filter(validListing),
      fetchedAt: data.fetchedAt,
      attemptedAt,
      provider,
      primaryStatus,
    };
  return {
    ...(previous || unavailable),
    status: data?.status === "unconfigured" ? "unconfigured" : "unavailable",
    attemptedAt,
    provider,
    primaryStatus,
  };
}
async function load(d: ResearchItem, prior?: Research): Promise<Research> {
  const params = new URLSearchParams({
    model: d.model,
    brand: d.brand,
    category: d.category,
  });
  const marketParams = new URLSearchParams(params);
  if (d.storageGB) marketParams.set("storageGB", String(d.storageGB));
  const policySource = getProductSupport(d).policy?.source;
  const [markets, store, policy] = await Promise.all([
    Promise.all(
      marketKinds.map((kind) =>
        loadMarket(
          kind === "alternatives" ? params : marketParams,
          kind,
          prior?.market[kind],
        ),
      ),
    ),
    refreshCatalogForDevice(d)
      .then((domestic) => {
        const missing = domestic.unavailableSources || [];
        if (missing.length && prior) {
          for (const group of [
            "parts",
            "alternatives",
            "refurbished",
          ] as const) {
            const retained =
              prior.domestic[group]?.filter((row) =>
                missing.includes(row.source),
              ) || [];
            if (retained.length)
              domestic[group] = [...(domestic[group] || []), ...retained];
          }
        }
        return { domestic, storeOffline: missing.length > 0 };
      })
      .catch(() => ({
        domestic: prior?.domestic || { parts: [], alternatives: [] },
        storeOffline: true,
      })),
    policySource ? remote("warranty-policy", params) : Promise.resolve(null),
  ]);
  const checkedTime =
    typeof policy?.checkedAt === "string" ? Date.parse(policy.checkedAt) : NaN;
  const checked = Number.isFinite(checkedTime)
    ? new Date(checkedTime + 9 * 3600000).toISOString().slice(0, 10)
    : "";
  const valid =
    !!policySource &&
    policy?.status === "ok" &&
    policy.source === policySource &&
    Number.isInteger(policy.years) &&
    policy.years >= 1 &&
    policy.years <= 10 &&
    isDate(checked);
  return {
    market: { used: markets[0], parts: markets[1], alternatives: markets[2] },
    ...store,
    policy: valid
      ? { years: policy.years, source: policy.source, checkedAt: checked }
      : prior?.policy,
    policyOffline: !!policySource && !valid,
  };
}
export function refreshResearch(
  d: ResearchItem,
  force = false,
): Promise<Research> {
  const key = researchKey(d);
  const active = inflight.get(key);
  if (active) return active;
  const last = cache.get(key);
  if (!force && last && Date.now() - last.when < ttl)
    return Promise.resolve(last.result);
  const pending = load(d, last?.result)
    .then((result) => {
      cache.delete(key);
      cache.set(key, { result, when: Date.now() });
      if (cache.size > 60) cache.delete(cache.keys().next().value!);
      return result;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, pending);
  return pending;
}

export function refreshedWarranty(
  d: Device,
  policy: CurrentPolicy,
  now: string,
): Warranty | undefined {
  const item = researchItem(d);
  const spec = item && getProductSupport(item).policy;
  if (
    !spec ||
    spec.source !== policy.source ||
    d.condition !== "new" ||
    d.country !== "대한민국" ||
    d.purchaseDateUnknown ||
    !isDate(d.purchaseDate) ||
    d.purchaseDate > now
  )
    return undefined;
  const previous = d.warranty.find((w) => w.item === "본체");
  // Only replace software-derived estimates. Preserve manual estimates, explicit
  // manufacturer confirmations, and confirmations awaiting revalidation.
  if (
    previous &&
    (previous.state === "confirmed" ||
      previous.reconfirmationRequired ||
      (previous.state === "estimated" &&
        (previous.source !== spec.source ||
          previous.note.includes("직접 입력"))))
  )
    return undefined;
  return {
    item: "본체",
    start: d.purchaseDate,
    expiry: addYears(d.purchaseDate, policy.years),
    state: "estimated",
    source: policy.source,
    checkedAt: policy.checkedAt,
    note: `국내 신품 ${spec.title}의 제한 하드웨어 보증 ${policy.years}년을 적용한 예상일입니다. 보증 대상과 실제 기한은 구매 증빙을 제시해 공식 A/S에서 확인해 주세요.`,
  };
}
