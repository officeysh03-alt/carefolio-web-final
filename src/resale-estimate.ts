import { daysUntil, isDate, today, type Device } from "./domain.ts";
import {
  researchItem,
  researchKey,
  type Research,
  type ResearchItem,
} from "./product-research.ts";
import {
  summarizeReferencePrices,
  reusableSaleReferences,
  type ReferencePrice,
} from "./reference-prices.ts";

/** Respect the stored check date and invalidate selections whose evidence changed. */
export function reusableDeviceReferences(device: Device, references: readonly ReferencePrice[], now = today()) {
  const item = researchItem(device);
  return item ? reusableSaleReferences({model: item.model, category: item.category, storageGB: item.storageGB,
    grade: device.profile?.grade === "good" || device.profile?.grade === "fair" ? device.profile.grade : undefined}, references, now) : [];
}

export function usableResaleComparable(device: Device, references: readonly ReferencePrice[], now = today()) {
  const saved = device.profile?.resaleComparable;
  const item = researchItem(device);
  if (!saved || !item || saved.identityKey !== researchKey(item) || saved.grade !== device.profile?.grade) return undefined;
  const age = daysUntil(now, saved.checkedAt);
  if (age === undefined || age < 0 || age > 30) return undefined;
  if (saved.referenceId && !reusableDeviceReferences(device, references, now).some(ref => ref.id === saved.referenceId && ref.price === saved.priceWon && ref.observedAt === saved.checkedAt)) return undefined;
  return saved;
}

type NoEstimate = {
  status:
    | "insufficient"
    | "condition-required"
    | "model-required"
    | "needs-appraisal";
  message: string;
};
type Recommendation = {
  status: "ready";
  currency: string;
  suggested: number;
  low: number;
  high: number;
  baseline: number;
  deduction: number;
  sampleCount: number;
  basisLabel: string;
  message: string;
};
export type ResaleEstimate = NoEstimate | Recommendation;
type Anchor = {
  currency: string;
  lower: number;
  middle: number;
  upper: number;
  count: number;
  label: string;
};

function storedAnchor(
  device: Device,
  product: ResearchItem,
  references: readonly ReferencePrice[],
  now: string,
): Anchor | undefined {
  // The historical "damaged" group contains both cosmetic damage and broken
  // devices. It cannot serve as a normal-working baseline for a repair deduction.
  const grade = device.profile?.grade;
  if (grade !== "good" && grade !== "fair") return;
  const identity = {
    model: product.model,
    category: product.category,
    storageGB: product.storageGB,
    grade,
  };
  const { groups } = summarizeReferencePrices(identity, references, now, true);
  for (const kind of ["sold", "listing"] as const) {
    const group = groups[kind];
    if (
      group.status === "sufficient" &&
      group.lowerQuartile !== undefined &&
      group.median !== undefined &&
      group.upperQuartile !== undefined
    )
      return {
        currency: "KRW",
        lower: group.lowerQuartile,
        middle: group.median,
        upper: group.upperQuartile,
        count: group.count,
        label: `최근 30일 원화 ${group.label} · 정상 작동 확인 · 외관 ${grade === "good" ? "양호" : "사용감 있음"}`,
      };
  }
}

function listingKey(link: string): string | undefined {
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || url.username || url.password) return;
    url.hash = "";
    // Options of one listing and campaign links are not separate observations.
    for (const key of [...url.searchParams.keys()])
      if (
        /^utm_|^(?:var|variant|gclid|fbclid|mkevt|mkcid|campid|customid|toolid|_trksid)$/i.test(
          key,
        )
      )
        url.searchParams.delete(key);
    url.searchParams.sort();
    return url.href;
  } catch {
    return;
  }
}

function quartile(sorted: number[], q: number) {
  const position = (sorted.length - 1) * q;
  const left = Math.floor(position);
  return (
    sorted[left] +
    (sorted[Math.ceil(position)] - sorted[left]) * (position - left)
  );
}

// The caller supplies the used-market response for this exact device identity.
// One currency and one storefront per pool; no cross-country currency conversion.
function overseasAnchor(
  market: Research["market"]["used"] | undefined,
  now: string,
): Anchor | undefined {
  if (!market || market.status !== "ok" || !market.fetchedAt) return;
  const time = Date.parse(market.fetchedAt);
  if (!Number.isFinite(time)) return;
  const age = daysUntil(now, today(new Date(time)));
  if (age === undefined || age < 0 || age > 30) return;
  const groups = new Map<
    string,
    { source: string; currency: string; listings: Map<string, number> }
  >();
  for (const item of market.offers) {
    const source = item.source.trim();
    const link = listingKey(item.url);
    if (
      !link ||
      !source ||
      !/^[A-Z]{3}$/.test(item.currency) ||
      !Number.isFinite(item.price) ||
      item.price <= 0
    )
      continue;
    const id = JSON.stringify([source, item.currency]);
    const group = groups.get(id) || {
      source,
      currency: item.currency,
      listings: new Map<string, number>(),
    };
    const previous = group.listings.get(link);
    // Conflicting option prices for a single page give no unique device price.
    group.listings.set(
      link,
      previous === undefined || previous === item.price ? item.price : NaN,
    );
    groups.set(id, group);
  }
  let strongest: Anchor | undefined;
  for (const { source, currency, listings } of groups.values()) {
    const prices = [...listings.values()]
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (prices.length < 3) continue;
    const label = `${source} 중고 게시가격 · ${currency}`;
    if (
      strongest &&
      (strongest.count > prices.length ||
        (strongest.count === prices.length && strongest.label <= label))
    )
      continue;
    strongest = {
      lower: quartile(prices, 0.25),
      middle: quartile(prices, 0.5),
      upper: quartile(prices, 0.75),
      currency,
      count: prices.length,
      label,
    };
  }
  return strongest;
}

function currencyRound(value: number, currency: string) {
  const places =
    new Intl.NumberFormat("ko-KR", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  return Number(value.toFixed(places));
}

export function recommendResalePrice(
  device: Device,
  references: readonly ReferencePrice[],
  market?: Research["market"]["used"],
  now = today(),
  manualBaselineWon?: number,
): ResaleEstimate {
  const condition = device.profile?.resaleCondition;
  if (!condition)
    return {
      status: "condition-required",
      message:
        "가격을 추천하려면 판매할 기기의 작동 상태와 하자를 확인해 주세요.",
    };
  if (condition.level === "broken")
    return {
      status: "needs-appraisal",
      message:
        "작동하지 않는 기기는 같은 고장 증상의 매입 견적이나 부품용 거래 가격을 확인해 주세요.",
    };
  if (condition.level === "none" && device.profile?.grade === "damaged")
    return {
      status: "condition-required",
      message:
        "외관이 ‘파손·고장’이고 판매 하자는 ‘없음’으로 기록돼 있어요. 실제 상태를 다시 확인해 주세요.",
    };
  const identity = researchItem(device);
  if (!identity)
    return {
      status: "model-required",
      message: "같은 제품의 가격을 비교할 수 있게 모델명을 확인해 주세요.",
    };
  if (!isDate(now))
    return {
      status: "insufficient",
      message: "참고가격의 조회 기준일을 확인할 수 없어요.",
    };

  const functional = condition.level === "functional";
  const repair = condition.repairCostWon;
  if (
    functional &&
    (!Number.isSafeInteger(repair) || repair === undefined || repair < 0)
  )
    return {
      status: "needs-appraisal",
      message:
        "기능 하자가 있으면 센터에서 확인한 수리 견적을 원 단위로 입력해 주세요. 무상 수리를 확인했다면 0원을 입력할 수 있어요.",
    };
  let anchor = storedAnchor(device, identity, references, now);
  const manualValid =
    typeof manualBaselineWon === "number" &&
    Number.isSafeInteger(manualBaselineWon) &&
    manualBaselineWon > 0 &&
    manualBaselineWon <= 1e9;
  let manual = false,
    foreign = false;
  if (!anchor && manualValid) {
    manual = true;
    anchor = {
      currency: "KRW",
      lower: manualBaselineWon,
      middle: manualBaselineWon,
      upper: manualBaselineWon,
      count: 1,
      label: "직접 확인한 정상 작동품 가격 · 원화",
    };
  }
  if (!anchor && !functional && device.profile?.grade !== "damaged") {
    if (
      market?.status === "ok" &&
      market.offers.length > 0 &&
      ["phone", "tablet", "laptop"].includes(identity.category) &&
      !identity.storageGB &&
      !/\d+\s*(GB|TB)\b/i.test(identity.model)
    )
      return {
        status: "insufficient",
        message:
          "기기 상태에 저장 용량을 입력하면 다른 용량의 해외 매물이 섞이지 않게 가격을 비교할 수 있어요.",
      };
    anchor = overseasAnchor(market, now);
    foreign = !!anchor;
  }
  if (!anchor)
    return {
      status: "insufficient",
      message: functional
        ? "수리비를 반영하려면 같은 모델의 정상 작동을 확인한 원화 가격이 필요해요. 최근 거래완료가나 게시가격을 종류별로 3건 모으거나 직접 확인한 정상 작동품 가격을 입력해 주세요."
        : "같은 모델의 비교 가능한 가격이 부족해요. 비슷한 외관의 정상 작동품 가격을 직접 확인해 입력할 수 있어요.",
    };

  // For cosmetic wear use the observed lower quartile instead of an invented
  // discount rate. A single manually matched appearance is already reflected.
  const cosmetic = condition.level === "cosmetic";
  const baseline = currencyRound(
    cosmetic ? anchor.lower : anchor.middle,
    anchor.currency,
  );
  const deduction = functional ? repair! : 0;
  const suggested = currencyRound(baseline - deduction, anchor.currency);
  if (suggested <= 0)
    return {
      status: "needs-appraisal",
      message:
        "수리 견적이 정상 작동품 기준 가격 이상이에요. 현재 상태 그대로의 매입 견적을 확인해 주세요.",
    };
  const bottom = currencyRound(anchor.lower - deduction, anchor.currency);
  const notes: string[] = [];
  if (manual) notes.push("직접 확인한 가격 1건을 기준으로 삼았어요.");
  if (foreign)
    notes.push(
      "외관 등급을 따로 맞추지 않은 해외 매물의 게시가격이에요. 국내 거래가와 배송비는 반영하지 않았어요.",
    );
  if (functional)
    notes.push("정상 작동품 기준 가격에서 확인한 수리비를 한 번 뺐어요.");
  else if (cosmetic && !manual)
    notes.push("외관 하자를 고려해 비교 가격의 하위 25% 지점을 선택했어요.");
  else if (cosmetic)
    notes.push(
      "비슷한 외관의 가격을 입력한 것으로 보고 별도 감액하지 않았어요.",
    );
  else if (!manual) notes.push("비교 가격의 중앙값을 추천해요.");
  if (bottom <= 0)
    notes.push(
      "낮은 쪽의 비교 가격은 수리비를 감당하지 못해 단일 참고값만 표시해요.",
    );
  return {
    status: "ready",
    currency: anchor.currency,
    suggested,
    low: bottom > 0 ? bottom : suggested,
    high:
      bottom > 0
        ? currencyRound(
            (cosmetic ? anchor.middle : anchor.upper) - deduction,
            anchor.currency,
          )
        : suggested,
    baseline,
    deduction,
    sampleCount: anchor.count,
    basisLabel: anchor.label,
    message: notes.join(" "),
  };
}
