import type { Device } from "./domain.ts";

type CatalogDevice = Pick<Device, "brand" | "model" | "name" | "category">;
export type CatalogOffer = {
  title: string;
  price: number;
  source: string;
  url: string;
  checkedAt: string;
  note: string;
};
export type DeviceCatalog = {
  parts: CatalogOffer[];
  alternatives: CatalogOffer[];
  refurbished?: CatalogOffer[];
  unavailableSources?: string[];
};

// Date the published KRW references were checked. Only a successful store
// response below gets a new date. These are retail parts, excluding repair labor.
const checkedAt = "2026-12-02";
const sonyKits: Record<string, [string, number, string]> = {
  wh1000xm4: ["WH-1000XM4 이어패드 셀프수리키트", 38000, "110525843"],
  wh1000xm5: ["WH-1000XM5 이어패드 셀프수리키트", 36000, "113368333"],
  wh1000xm6: ["WH-1000XM6 이어패드 셀프수리키트", 36000, "133637469"],
  whch720n: ["WH-CH720N 이어패드 셀프수리키트", 30000, "133239625"],
  wf1000xm5: ["WF-1000XM5 충전 케이스", 110000, "132420791"],
};

// Earbud identifiers (USB-C and Lightning versions), not charging case IDs.
// https://support.apple.com/ko-kr/109525
const airPodsPro2Models = new Set([
  "A3047",
  "A3048",
  "A3049",
  "A2931",
  "A2699",
  "A2698",
]);

export function airPodsPro2Model(raw: string, appleBrand = false) {
  const value = raw.normalize("NFKC").trim();
  // A bare part number in an arbitrary receipt or an unknown brand is ambiguous.
  if (appleBrand && airPodsPro2Models.has(value.toUpperCase())) {
    return value.toUpperCase();
  }
  const model = value
    .replace(/^(?:apple|애플)\s*/iu, "")
    .replace(
      /\s+(?:이어폰|이어버드|헤드셋|헤드폰|earbuds?|earphones?|headphones|headset)$/iu,
      "",
    );
  const suffix = /(?:\s*[·-]\s*|\s+)(a\d{4})$|\s*\(\s*(a\d{4})\s*\)$/iu.exec(
    model,
  );
  const family = (suffix ? model.slice(0, suffix.index) : model)
    .replace(/[\s‐‑–—-]+/gu, "")
    .toLowerCase();
  if (!/^(?:airpodspro|에어팟프로)(?:2(?:세대)?|\(2세대\))$/.test(family)) {
    return undefined;
  }
  const code = (suffix?.[1] || suffix?.[2])?.toUpperCase();
  if (code && !airPodsPro2Models.has(code)) return undefined;
  return code ? "AirPods Pro 2 · " + code : "AirPods Pro 2";
}

function modelKey(device: CatalogDevice) {
  // A saved model takes precedence over a nickname that mentions another device.
  return (device.model.trim() || device.name)
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/^(sony|소니|apple|애플|attack\s*shark|어택샤크)\s*/u, "")
    .replace(/\s+(헤드폰|헤드셋|이어폰|headphones|headset)$/u, "")
    .replace(/(\d|he)\s+(키보드|keyboard)$/u, "$1")
    .replace(/[\s‐‑–—-]+/gu, "");
}

function isHeadphone(device: CatalogDevice, key: string) {
  if (device.category !== "audio") return false;
  const description = device.model + " " + device.name;
  if (
    /스피커|이어폰|이어버드|speaker|earbuds|earphones/i.test(description) ||
    /^wf\d/.test(key)
  )
    return false;
  return (
    /헤드폰|헤드셋|headphones?|headsets?/i.test(description) ||
    /^(?:wh(?:1000xm\d|ch\d+n?)|airpodsmax\d?|에어팟맥스\d?|l90)$/.test(key)
  );
}

export function catalogForDevice(device: CatalogDevice): DeviceCatalog {
  const result: DeviceCatalog = { parts: [], alternatives: [] };
  const key = modelKey(device);
  if (device.category === "audio" || device.category === "other") {
    const kit = Object.hasOwn(sonyKits, key) ? sonyKits[key] : undefined;
    if (kit && (device.brand === "기타" || String(device.brand) === "Sony")) {
      result.parts.push({
        title: kit[0],
        price: kit[1],
        source: "소니스토어",
        url: "https://store.sony.co.kr/product-view/" + kit[2],
        checkedAt,
        note:
          key === "wf1000xm5"
            ? "이어폰 유닛을 제외한 충전 케이스 가격입니다."
            : "이 모델에 맞는 교체용 이어패드 키트의 부품 가격입니다.",
      });
    }
    if (device.brand === "Apple" || device.brand === "기타") {
      if (/^(?:airpodsmax|에어팟맥스)(?:2(?:세대)?)?$/.test(key)) {
        result.parts.push({
          title: "AirPods Max 이어 쿠션",
          price: 85000,
          source: "Apple Store",
          url: "https://www.apple.com/kr/shop/product/ma6c4fe/a",
          checkedAt,
          note: "AirPods Max용 정품 좌우 이어 쿠션 한 세트입니다.",
        });
      } else if (
        airPodsPro2Model(
          device.model.trim() || device.name,
          device.brand === "Apple",
        )
      ) {
        result.parts.push({
          title: "AirPods Pro 2 이어팁 4세트",
          price: 19000,
          source: "Apple Store",
          url: "https://www.apple.com/kr/shop/product/mc4v4fe/a",
          checkedAt,
          note: "2세대용 XS·S·M·L 크기가 한 세트씩 들어 있습니다.",
        });
      }
    }
  }
  if (
    device.category === "keyboard" &&
    !/매직키보드|magickeyboard|a3203|mxcl3kh/.test(key)
  ) {
    result.alternatives.push({
      title: "Magic Keyboard USB-C 한국어",
      price: 139000,
      source: "Apple Store",
      url: "https://www.apple.com/kr/shop/product/mxcl3kh/a",
      checkedAt,
      note: "한국어 키 배열과 숫자패드 없는 무선 키보드를 원하는 경우의 후보입니다. Mac·iPad 등 사용 기기의 OS 요건을 확인하세요.",
    });
  }
  return result;
}

const storefront = "https://attackshark.kr";
const keyboard = "attack-shark-x87-tri-mode-gasket-mechanical-keyboard";
const headset = "l90-ultralight-wireless-gaming-headset-rgb";
const keyboardCable =
  "attackshark-c01pro-coiled-keyboard-cable-usb-c-braided-mechanical-keyboard";
type StoreItem = {
  group: "parts" | "alternatives";
  handle: string;
  note: string;
};

function storeItems(device: CatalogDevice): StoreItem[] {
  const items: StoreItem[] = [];
  const key = modelKey(device);
  if (device.category === "keyboard") {
    if (key !== "x87") {
      items.push({
        group: "alternatives",
        handle: keyboard,
        note: "숫자패드 없는 87키 ANSI 기계식 키보드입니다. PC·Mac에서 유선·블루투스·2.4GHz로 연결합니다.",
      });
    }
    // Only offer a removable cable for models documented with that connector.
    if (["x87", "x68he", "x68prohe"].includes(key)) {
      items.push({
        group: "parts",
        handle: keyboardCable,
        note: "키보드 USB-C 단자와 컴퓨터 USB-A 단자를 연결하는 교체 케이블입니다.",
      });
    }
  } else if (isHeadphone(device, key) && key !== "l90") {
    items.push({
      group: "alternatives",
      handle: headset,
      note: "게임·음성 채팅용 접이식 헤드셋입니다. 분리형 마이크와 2.4GHz·블루투스·3.5mm 연결을 지원합니다.",
    });
  }
  return items;
}

export function hasLiveCatalogForDevice(device: CatalogDevice) {
  return storeItems(device).length > 0;
}

type ProductResponse = {
  handle: string;
  title: string;
  variants: {
    nodes: Array<{
      title: string;
      availableForSale: boolean;
      price: { amount: string; currencyCode: string };
    }>;
  };
};

/** Tokenless Shopify Storefront API. Only fixed public handles leave the device. */
async function refreshAttackShark(
  device: CatalogDevice,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<DeviceCatalog> {
  const items = storeItems(device);
  const result: DeviceCatalog = { parts: [], alternatives: [] };
  if (!items.length) return result;
  const products = items.map(
    ({ handle }, index) =>
      "p" +
      index +
      ': product(handle: "' +
      handle +
      '") { handle title variants(first: 25) { nodes { title availableForSale price { amount currencyCode } } } }',
  );
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(cancel, 9000);
  try {
    const response = await request(storefront + "/api/2026-10/graphql.json", {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        query:
          "query @inContext(country: KR, language: KO) { " +
          products.join(" ") +
          " }",
      }),
    });
    if (!response.ok) throw new Error("공식 스토어에 연결하지 못했어요.");
    const payload: {
      data?: Record<string, ProductResponse | null>;
      errors?: unknown[];
    } = await response.json();
    if (!payload.data || payload.errors?.length)
      throw new Error("공식 스토어가 상품 정보를 보내지 않았어요.");
    const date = new Date(Date.now() + 9 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    for (const [index, item] of items.entries()) {
      const product = payload.data["p" + index];
      if (!product || product.handle !== item.handle || !product.title?.trim())
        continue;
      const available = product.variants.nodes.filter(
        (v) =>
          v.availableForSale === true &&
          v.price.currencyCode === "KRW" &&
          Number.isSafeInteger(Number(v.price.amount)) &&
          Number(v.price.amount) > 0,
      );
      const option = available.sort(
        (a, b) => Number(a.price.amount) - Number(b.price.amount),
      )[0];
      if (option) {
        result[item.group].push({
          title: product.title,
          price: Number(option.price.amount),
          source: "ATTACK SHARK 한국 스토어",
          url: storefront + "/products/" + item.handle,
          checkedAt: date,
          note:
            item.note +
            " 조회 옵션은 " +
            option.title.replace(/ \/ Default$/i, "") +
            "입니다.",
        });
      }
    }
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
  return result;
}

function keychronRefurbModel(device: CatalogDevice) {
  if (
    device.category !== "keyboard" ||
    (device.brand !== "기타" && String(device.brand) !== "Keychron")
  )
    return;
  const key = modelKey(device)
    .replace(/^(키크론|keychron)/, "")
    .replace(/^레모키/, "lemokey");
  if (
    !device.model.trim() &&
    !/키크론|keychron|레모키|lemokey/i.test(device.name)
  )
    return;
  if (["b2pro", "b6pro", "lemokeyx3"].includes(key)) return key;
}

export async function refreshCatalogForDevice(
  device: CatalogDevice,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<DeviceCatalog> {
  const key = keychronRefurbModel(device);
  const storeRequest = refreshAttackShark(device, signal, request);
  if (!key) return storeRequest;
  const timeout = AbortSignal.timeout(10000);
  const refurbRequest = request(
    "/.netlify/functions/keychron-refurb?model=" + key,
    {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    },
  ).then(async (response) => {
    if (!response.ok)
      throw new Error("키크론 공식몰의 가격을 확인하지 못했어요.");
    const payload = await response.json();
    if (!Array.isArray(payload.refurbished))
      throw new Error("키크론 리퍼 상품 응답을 확인할 수 없어요.");
    return payload.refurbished as CatalogOffer[];
  });
  const [store, refurb] = await Promise.allSettled([
    storeRequest,
    refurbRequest,
  ]);
  if (signal?.aborted) throw new Error("조회를 중단했어요.");
  if (store.status === "rejected" && refurb.status === "rejected")
    throw store.reason;
  const result: DeviceCatalog =
    store.status === "fulfilled"
      ? store.value
      : {
          parts: [],
          alternatives: [],
          unavailableSources: ["ATTACK SHARK 한국 스토어"],
        };
  if (refurb.status === "fulfilled") result.refurbished = refurb.value;
  else result.unavailableSources = ["키크론 한국 공식몰"];
  return result;
}
