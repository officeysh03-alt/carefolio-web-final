// Keep this module independent of AppData: domain.ts validates backup records
// with it, so importing domain.ts here would introduce a runtime cycle.
function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1900 &&
    year <= 2200 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}
function daysUntil(value: string, now: string): number | undefined {
  if (!isDate(value) || !isDate(now)) return undefined;
  const utc = (date: string) => {
    const [year, month, day] = date.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((utc(value) - utc(now)) / 86400000);
}

export type ReferenceGrade = "good" | "fair" | "damaged";
export const referenceOperationLabels = {
  unknown: "작동 미확인",
  working: "정상 작동 확인",
  impaired: "일부 기능 이상",
  broken: "고장·부품용",
} as const;
export type ReferenceOperation = keyof typeof referenceOperationLabels;
export type ReferencePriceKind = "listing" | "buyback" | "sold";
export type ReferencePrice = {
  id: string;
  model: string;
  storageGB?: number;
  category?: "audio" | "keyboard";
  grade: ReferenceGrade;
  operation?: ReferenceOperation;
  kind: ReferencePriceKind;
  price: number;
  source: string;
  sourceUrl: string;
  observedAt: string;
  sample?: boolean;
};
export type ReferenceIdentity = {
  model: string;
  category?: string;
  storageGB?: number;
  grade?: ReferenceGrade;
};
export type ReferencePriceGroup = {
  kind: ReferencePriceKind;
  label: string;
  status: "sufficient" | "insufficient";
  /** At most one latest observation from each distinct source URL. */
  count: number;
  sourceCount: number;
  min?: number;
  median?: number;
  lowerQuartile?: number;
  upperQuartile?: number;
  max?: number;
};
export type ReferencePriceSummary = {
  identityComplete: boolean;
  eligibleCount: number;
  excludedCount: number;
  deduplicatedCount: number;
  groups: Record<ReferencePriceKind, ReferencePriceGroup>;
};

const kinds: ReferencePriceKind[] = ["listing", "buyback", "sold"];
export function isPeripheralCategory(value: unknown): value is "audio" | "keyboard" {
  return value === "audio" || value === "keyboard";
}
const grades: ReferenceGrade[] = ["good", "fair", "damaged"];
export const referencePriceKindLabels: Record<ReferencePriceKind, string> = {
  listing: "게시가격",
  buyback: "매입 제시가격",
  sold: "거래 완료가격",
};

/** Keep variant words and '+' while normalizing typography, not model meaning. */
export function normalizeReferenceModel(model: string): string {
  return model
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\+/g, " plus ")
    .replace(/[\p{P}\p{S}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isPublicHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[")) {
    // Accept global-unicast IPv6 literals; exclude mapped/local/documentation IPs.
    const address = host.slice(1, -1);
    const prefix = Number.parseInt(address.split(":")[0], 16);
    return (
      prefix >= 0x2000 && prefix <= 0x3fff && !/^2001:db8(?::|$)/.test(address)
    );
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b, c] = host.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (
    !host.includes(".") ||
    host.length > 253 ||
    /(?:^|\.)(?:localhost|local|internal|test|invalid|example|onion)$/.test(
      host,
    )
  )
    return false;
  return host
    .split(".")
    .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

function canonicalSourceUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048)
    throw new Error("참고가격 출처는 공개 HTTPS 주소로 입력해 주세요.");
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("참고가격 출처 주소가 올바르지 않습니다.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !isPublicHost(url.hostname)
  )
    throw new Error(
      "참고가격 출처는 로그인 정보가 없는 공개 HTTPS 주소여야 합니다.",
    );
  url.hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  url.hash = "";
  // Tracking variants of one listing are not independent evidence.
  for (const key of [...url.searchParams.keys()])
    if (/^utm_|^(?:gclid|fbclid)$/i.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.href;
}

function record(input: unknown): Record<string, unknown> {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input))
  )
    throw new Error("참고가격 항목은 객체 형식이어야 합니다.");
  return input as Record<string, unknown>;
}
function text(value: unknown, field: string, max = 200): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new Error(`${field}을 올바르게 입력해 주세요.`);
  return value.trim();
}

/** Validate and return an independent, allowlisted record; never fetch a URL. */
export function validateReferencePrice(input: unknown): ReferencePrice {
  const value = record(input);
  const id = text(value.id, "참고가격 ID");
  const model = text(value.model, "모델명");
  if (!normalizeReferenceModel(model))
    throw new Error("모델명을 입력해 주세요.");
  if (value.category !== undefined && !isPeripheralCategory(value.category))
    throw new Error("용량 선택 품목은 keyboard 또는 audio로 입력해 주세요.");
  if (!(value.storageGB === undefined && isPeripheralCategory(value.category)) &&
      (!Number.isSafeInteger(value.storageGB) || (value.storageGB as number) <= 0))
    throw new Error("저장 용량은 0보다 큰 GB 단위 정수로 입력해 주세요.");
  if (!grades.includes(value.grade as ReferenceGrade))
    throw new Error("외관 상태는 양호·보통·파손 중 하나여야 합니다.");
  if (value.operation !== undefined &&
      (typeof value.operation !== "string" || !Object.hasOwn(referenceOperationLabels, value.operation)))
    throw new Error("작동 상태는 unknown, working, impaired, broken 중 하나여야 합니다.");
  if (!kinds.includes(value.kind as ReferencePriceKind))
    throw new Error("가격 종류는 게시·매입 제시·거래 완료 중 하나여야 합니다.");
  if (
    !Number.isSafeInteger(value.price) ||
    (value.price as number) <= 0 ||
    (value.price as number) > 1e9
  )
    throw new Error("참고가격은 1원부터 10억원까지 정수로 입력해 주세요.");
  if (typeof value.observedAt !== "string" || !isDate(value.observedAt))
    throw new Error("확인일은 올바른 YYYY-MM-DD 날짜로 입력해 주세요.");
  if (value.sample !== undefined && typeof value.sample !== "boolean")
    throw new Error("시연 자료 여부는 참 또는 거짓이어야 합니다.");
  return {
    id,
    model,
    ...(value.storageGB === undefined ? {} : { storageGB: value.storageGB as number }),
    ...(value.category === undefined ? {} : { category: value.category }),
    grade: value.grade as ReferenceGrade,
    operation: (value.operation ?? "unknown") as ReferenceOperation,
    kind: value.kind as ReferencePriceKind,
    price: value.price as number,
    source: text(value.source, "출처"),
    sourceUrl: canonicalSourceUrl(value.sourceUrl),
    observedAt: value.observedAt,
    ...(value.sample === undefined ? {} : { sample: value.sample }),
  };
}

export function parseReferencePrices(input: unknown): ReferencePrice[] {
  if (!Array.isArray(input) || input.length > 10000)
    throw new Error("참고가격 목록은 10,000개 이하의 배열이어야 합니다.");
  const result: ReferencePrice[] = [];
  const byId = new Map<string, string>();
  for (const item of input) {
    const validated = validateReferencePrice(item);
    const fingerprint = JSON.stringify(validated);
    if (byId.has(validated.id)) {
      if (byId.get(validated.id) !== fingerprint)
        throw new Error("같은 ID에 서로 다른 참고가격이 있습니다.");
      continue;
    }
    byId.set(validated.id, fingerprint);
    result.push(validated);
  }
  return result;
}

export function matchesReferenceDevice(item: ReferencePrice, identity: ReferenceIdentity, matchGrade = true) {
  return (!item.category || item.category === identity.category) &&
    normalizeReferenceModel(item.model) === normalizeReferenceModel(identity.model) &&
    item.storageGB === identity.storageGB && (!matchGrade || item.grade === identity.grade);
}

/** Individual verified observations a user may explicitly reuse for a sale estimate.
 * Excludes demo/expired/mismatched data and contradictory latest observations. */
export function reusableSaleReferences(identity: ReferenceIdentity, observations: readonly ReferencePrice[], now = today()): ReferencePrice[] {
  if (!isDate(now) || !identity.model.trim() ||
    (identity.grade !== "good" && identity.grade !== "fair") ||
    (!isPeripheralCategory(identity.category) && !identity.storageGB)) return [];
  const groups = new Map<string, ReferencePrice[]>();
  for (const item of parseReferencePrices(observations)) {
    const age = daysUntil(now, item.observedAt)!;
    if (item.sample || age < 0 || age > 30 || item.kind === "buyback" ||
      !matchesReferenceDevice(item, identity, false)) continue;
    const key = `${item.kind}:${item.sourceUrl}`;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(group => {
    group.sort((a,b) => b.observedAt.localeCompare(a.observedAt) || a.id.localeCompare(b.id));
    const first = group[0];
    if (first.operation !== "working" || first.grade !== identity.grade ||
      group.some(item => item.observedAt === first.observedAt &&
        (item.price !== first.price || item.operation !== first.operation || item.grade !== first.grade))) return [];
    return [first];
  }).sort((a,b) => Number(b.kind === "sold") - Number(a.kind === "sold") || b.observedAt.localeCompare(a.observedAt) || a.id.localeCompare(b.id));
}

function quartile(prices: number[], fraction: number) {
  const position = (prices.length - 1) * fraction;
  const left = Math.floor(position);
  return Math.round(prices[left] + (prices[Math.ceil(position)] - prices[left]) * (position - left));
}

/** A descriptive comparison only; kinds and device identities are never mixed. */
export function summarizeReferencePrices(
  identity: ReferenceIdentity,
  observations: unknown,
  now = today(),
  workingOnly = false,
): ReferencePriceSummary {
  if (!isDate(now))
    throw new Error("기준일은 올바른 YYYY-MM-DD 날짜여야 합니다.");
  const device = record(identity);
  const model =
    typeof device.model === "string"
      ? normalizeReferenceModel(device.model)
      : "";
  const identityComplete =
    !!model &&
    ((isPeripheralCategory(device.category) && device.storageGB === undefined) ||
      (Number.isSafeInteger(device.storageGB) && (device.storageGB as number) > 0)) &&
    grades.includes(device.grade as ReferenceGrade);
  const parsed = parseReferencePrices(observations);
  const eligible = parsed.filter((item) => {
    const age = daysUntil(now, item.observedAt)!;
    return (
      identityComplete &&
      !item.sample &&
      age >= 0 &&
      age <= 30 &&
      matchesReferenceDevice(item, identity, !workingOnly)
    );
  });
  const groups = {} as Record<ReferencePriceKind, ReferencePriceGroup>;
  let distinctCount = 0;
  let excludedByOperation = 0;
  const workingMatch = (item: ReferencePrice) => item.operation === "working" && item.grade === identity.grade;
  for (const kind of kinds) {
    const bySource = new Map<string, ReferencePrice>();
    for (const item of eligible.filter((entry) => entry.kind === kind)) {
      const previous = bySource.get(item.sourceUrl);
      // A repeated listing contributes only its most recent observation. A
      // deterministic same-date tie avoids input ordering changing the summary.
      // When the same day's reports disagree about whether an item works,
      // do not use that URL as evidence of a working price.
      const sameDay = previous?.observedAt === item.observedAt;
      const conflictingOperation = workingOnly && previous && sameDay &&
        workingMatch(previous) !== workingMatch(item);
      if (
        !previous ||
        item.observedAt > previous.observedAt ||
        (sameDay && (conflictingOperation ? !workingMatch(item) : item.id < previous.id))
      )
        bySource.set(item.sourceUrl, item);
    }
    const selected = [...bySource.values()].filter(item => !workingOnly || workingMatch(item));
    distinctCount += bySource.size;
    excludedByOperation += bySource.size - selected.length;
    const group: ReferencePriceGroup = {
      kind,
      label: referencePriceKindLabels[kind],
      status: selected.length >= 3 ? "sufficient" : "insufficient",
      count: selected.length,
      sourceCount: selected.length,
    };
    if (selected.length >= 3) {
      const prices = selected.map((item) => item.price).sort((a, b) => a - b);
      const middle = Math.floor(prices.length / 2);
      group.min = prices[0];
      group.lowerQuartile = quartile(prices, 0.25);
      group.upperQuartile = quartile(prices, 0.75);
      group.median =
        prices.length % 2
          ? prices[middle]
          : (prices[middle - 1] + prices[middle]) / 2;
      group.max = prices[prices.length - 1];
    }
    groups[kind] = group;
  }
  return {
    identityComplete,
    eligibleCount: eligible.length - excludedByOperation,
    excludedCount: parsed.length - eligible.length + excludedByOperation,
    deduplicatedCount: eligible.length - distinctCount,
    groups,
  };
}
