// eBay Browse v1 returns current asking prices. The US marketplace has a
// destination filter for Korea; the advertised currency is kept unchanged.
const searchEndpoint = "https://api.ebay.com/buy/browse/v1/item_summary/search";
const tokenEndpoint = "https://api.ebay.com/identity/v1/oauth2/token";
// The merchant's public Shopify Storefront API supports tokenless product
// queries. Inspect the actual variant price/currency/stock and seller condition.
const eraEndpoint = "https://retail.era.ca/api/2026-10/graphql.json";
const categories = new Set([
  "phone",
  "tablet",
  "laptop",
  "keyboard",
  "audio",
  "appliance",
  "other",
]);
const kinds = new Set(["used", "parts", "alternatives"]);
const usedConditions = ["3000", "4000", "5000", "6000"];
const products = {
  phone: { keyword: "smartphone", category: "9355" },
  tablet: { keyword: "tablet", category: "171485" },
  laptop: { keyword: "laptop", category: "175672" },
  keyboard: { keyword: "computer keyboard", category: "33963" },
  headphones: { keyword: "headphones", category: "112529" },
  speaker: { keyword: "speaker" },
};
const partName =
  /\b(?:key\s?caps?|key\s+switch(?:es)?|scissor clips?|stabili[sz]ers?|ear\s?(?:pads?|cushions?|tips?)|headband|battery|batteries|motherboard|logic board|daughterboard|PCB|flex cable|display assembly|lcd (?:screen|assembly|display)|screen replacement|hinges?|trackpad|charging (?:port|board)|replacement fan|speaker driver)\b/i;
const accessory =
  /\b(?:accessor(?:y|ies)|replacement|compatible with|screen protector|protective case|carrying case|cover|skin|sleeve|adapter|charger|charging case|cables?|box only|empty box|packaging only|sticker|manual only|receiver only|stand only|repair service)\b/i;
const unusable =
  /\b(?:as[ -]is|for (?:parts|repair)|not (?:working|functional)|non[ -]?working|broken|untested|parts only|no power|water damaged|locked to owner|activation lock|bad esn|blacklisted)\b/i;
const fullDeviceLeaves = new Set([
  "9355",
  "171485",
  "177",
  "111422",
  "33963",
  "112529",
  "171821",
]);
const includedPart =
  /\b(?:with|includes?|including|installed|fitted)\b.{0,22}\b(?:replacement|new|battery|ear\s?pads?|key\s?caps?|screen)\b|\b(?:battery health|battery capacity|battery installed|box only|repair service)\b/i;

function clean(value) {
  return value
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} +.\-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function englishName(value) {
  return value
    .replace(/아이폰/g, "iPhone ")
    .replace(/아이패드/g, "iPad ")
    .replace(/갤럭시/g, "Galaxy ")
    .replace(/에어팟/g, "AirPods ")
    .replace(/맥북/g, "MacBook ")
    .replace(/로지텍/g, "Logitech ")
    .replace(/프로맥스|프로 맥스/g, "Pro Max ")
    .replace(/프로/g, "Pro ")
    .replace(/울트라/g, "Ultra ")
    .replace(/플러스/g, "Plus ")
    .replace(/미니/g, "Mini ")
    .replace(/소니/g, "Sony ")
    .replace(/\s+/g, " ")
    .trim();
}

export function readMarketQuery(url) {
  const params = new URL(url).searchParams;
  const kind = params.get("kind");
  const category = params.get("category");
  const model = params.get("model") ?? "";
  const brand = params.get("brand") ?? "";
  if (
    !kinds.has(kind) ||
    !categories.has(category) ||
    model.length > 100 ||
    brand.length > 50
  )
    return null;
  let storageGB;
  let searchModel = model;
  if (["phone", "tablet", "laptop"].includes(category)) {
    const fromUrl = params.get("storageGB");
    if (
      fromUrl !== null &&
      (!/^\d{1,5}$/.test(fromUrl) || +fromUrl < 1 || +fromUrl > 16384)
    )
      return null;
    const capacities = storageCapacities(model);
    if (
      capacities.size > 1 ||
      (fromUrl && capacities.size && !capacities.has(+fromUrl))
    )
      return null;
    storageGB = fromUrl ? +fromUrl : capacities.values().next().value;
    if (
      storageGB !== undefined &&
      (!Number.isSafeInteger(storageGB) || storageGB < 1 || storageGB > 16384)
    )
      return null;
    // Search for the model independently of where the retailer writes capacity
    // (e.g. iPhone 15 Midnight 128GB, or a Shopify storage variant).
    if (capacities.size)
      searchModel = model.replace(
        /\d+(?:\.\d+)?\s*(?:GB|TB)(?:\s+(?:SSD|HDD|storage|RAM|memory))?\b/gi,
        " ",
      );
  }
  const keywords = englishName(clean(searchModel));
  if (keywords.length < 2 || !/[\p{L}\p{N}]/u.test(keywords)) return null;
  return {
    kind,
    model: keywords,
    category,
    brand: brand === "기타" ? "" : englishName(clean(brand)),
    ...(storageGB ? { storageGB } : {}),
  };
}

// A seller may advertise several configurations as "128/256GB"; the price
// then cannot be attributed to one capacity. Do not confuse RAM with storage.
function storageCapacities(text) {
  const capacities = new Set();
  const units = /(\d+(?:\.\d+)?(?:\s*[/|,]\s*\d+(?:\.\d+)?)*)\s*(GB|TB)\b/gi;
  for (const m of String(text).matchAll(units)) {
    const after = text.slice(m.index + m[0].length);
    const before = text.slice(0, m.index);
    const ramBefore =
      /\b(?:RAM|DDR\d*|memory)\s*[:=]?\s*$/i.test(before) &&
      !/\d\s*[GT]B\s+(?:RAM|DDR\d*|memory)\s*$/i.test(before);
    if (/^\s*(?:RAM|DDR\d*|memory)\b/i.test(after) || ramBefore) continue;
    for (const n of m[1].split(/\s*[/|,]\s*/))
      capacities.add(Number(n) * (m[2].toUpperCase() === "TB" ? 1024 : 1));
  }
  return capacities;
}

function storageMatches(query, title, variantTitle = "") {
  if (query.kind === "alternatives" || !query.storageGB) return true;
  const capacities = storageCapacities(title);
  const variant = storageCapacities(variantTitle);
  if (variant.size)
    return (
      variant.size === 1 &&
      variant.has(query.storageGB) &&
      (!capacities.size || capacities.has(query.storageGB))
    );
  if (capacities.size)
    return capacities.size === 1 && capacities.has(query.storageGB);
  // A display or ear pad normally identifies the device by model alone. A
  // replacement logic board, like a whole device, must specify the capacity.
  return (
    query.kind === "parts" &&
    !/\b(?:motherboard|logic board|storage|NAND)\b/i.test(title)
  );
}

function productFor({ category, model }) {
  if (Object.hasOwn(products, category)) return products[category];
  if (
    /headphones?|headset|earbuds?|airpods|buds|WH[- ]?\d|WF[- ]?\d|\b(?:G43[25]|G733|G735|Arctis|Kraken|QuietComfort)\b|헤드[셋폰]|이어폰/i.test(
      model,
    )
  )
    return products.headphones;
  if (/speaker|스피커/i.test(model)) return products.speaker;
  if (/keyboard|MX Keys|키보드/i.test(model)) return products.keyboard;
  if (/iPhone|Galaxy\s*S\d/i.test(model)) return products.phone;
  if (/iPad|Galaxy\s*Tab/i.test(model)) return products.tablet;
  if (/MacBook|laptop|노트북/i.test(model)) return products.laptop;
  return null;
}

// Match consecutive model tokens while tolerating punctuation in part numbers
// (WH-1000XM5 vs WH1000XM5). Boundaries keep K120 from matching K1200.
function modelPattern(model) {
  const tokens = model.toLowerCase().match(/[\p{L}\p{N}]+|\+/gu);
  if (!tokens?.length) return null;
  const pattern = tokens
    .map((token) => (token === "+" ? "\\+" : token))
    .join("[\\s._-]*");
  return new RegExp(
    "(?<![\\p{L}\\p{N}])" + pattern + "(?![\\p{L}\\p{N}+])",
    "iu",
  );
}

export function buildSearch(query, product = productFor(query)) {
  if (query.kind === "alternatives" && !product) return null;
  const url = new URL(searchEndpoint);
  const brand = modelPattern(query.brand)?.test(query.model) ? "" : query.brand;
  const keywords =
    query.kind === "alternatives"
      ? [query.brand, product.keyword]
      : [
          brand,
          query.model,
          query.kind === "parts"
            ? "replacement"
            : query.storageGB
              ? query.storageGB + "GB"
              : "",
        ];
  url.searchParams.set("q", keywords.filter(Boolean).join(" "));
  if (query.kind !== "parts" && product?.category)
    url.searchParams.set("category_ids", product.category);
  const conditions = query.kind === "used" ? usedConditions.join("|") : "1000";
  url.searchParams.set(
    "filter",
    "buyingOptions:{FIXED_PRICE},deliveryCountry:KR,conditionIds:{" +
      conditions +
      "}",
  );
  url.searchParams.set("limit", "40");
  return url;
}

function componentListing(item) {
  const title = item.title;
  if (!partName.test(title) || includedPart.test(title)) return false;
  if (
    /\b(?:screen protector|tempered glass|carrying case|protective case|travel (?:bag|case)|dust cover|phone case|skins?|stickers?|charger|manual|repair service)\b|보호필름|보호 케이스|수리 서비스/i.test(
      title,
    )
  )
    return false;
  if (item.leafCategoryIds?.some((id) => fullDeviceLeaves.has(String(id))))
    return false;
  return (
    /\b(?:for|replacement|spare)\b/i.test(title) ||
    item.categories?.some((category) =>
      /parts|components|cushions|earpads|keycaps|batteries/i.test(
        category.categoryName,
      ),
    )
  );
}

function hasVariantSuffix(title, match) {
  const suffix = title
    .slice(match.index + match[0].length)
    .replace(/^\s*\d+(?:\.\d+)?\s*(?:GB|TB)\b/i, "");
  if (
    /^[\s(,_.\[‐‑–—-]*(?:\+|(?:pro|max|mini|ultra|plus|lite|FE|SE|S|air)\b|프로|울트라|플러스|미니)/iu.test(
      suffix,
    )
  )
    return true;
  if (
    /^[\s(,_.\[-]*(?:for mac\b|for business\b|v\d+\b|gen(?:eration)?\s*\d+\b|\d+(?:st|nd|rd|th) gen\b|mark\s+(?:\d+|i+)\b)/i.test(
      suffix,
    )
  )
    return true;
  // Seller option ranges, such as "15 / 15 Pro" and "MX Keys / Mini",
  // cannot uniquely identify the item or the price of the matched model.
  return /^\s*[/|]\s*(?:\d|(?:iPhone|Galaxy|Mini|Pro|Max|Ultra|Plus|S)\b)|^\s*[,;&]\s*\d+\s*(?:pro|max|mini|ultra|plus)\b/i.test(
    suffix,
  );
}

function exactVariant(title, match) {
  if (!match || hasVariantSuffix(title, match)) return false;
  const tail = title.slice(match.index + match[0].length);
  const repeated = new RegExp(modelPattern(match[0]).source, "giu");
  for (const other of tail.matchAll(repeated))
    if (hasVariantSuffix(tail, other)) return false;
  return true;
}

function sameDevice(title, match) {
  if (
    !exactVariant(title, match) ||
    unusable.test(title) ||
    partName.test(title) ||
    accessory.test(title)
  )
    return false;
  if (
    /\b(?:compatible|compatibility|fits|phone case|mount|holder|film|protector|travel bag)\b|호환|케이스|필름|거치대|부품용/i.test(
      title,
    )
  )
    return false;
  if (
    /\b(?:combo|bundle|lot of \d+|\d+[ -]pack)\b/i.test(title) &&
    !/\b(?:combo|bundle|pack)\b/i.test(match[0])
  )
    return false;
  // A keyboard sold "for iPad Pro" is not a used iPad.
  if (
    /\b(?:for|fits)\s+(?:(?:apple|dell|hp|logitech|sony|samsung)\s+)?$/i.test(
      title.slice(0, match.index),
    )
  )
    return false;
  return true;
}

function compatibleVariantOption(variantTitle, query) {
  if (!variantTitle || variantTitle === "Default Title") return true;
  const options =
    variantTitle.match(/\b(?:pro|max|mini|ultra|plus|lite|FE|SE|S|air)\b/gi) ??
    [];
  return options.every((option) => modelPattern(option).test(query.model));
}

function matchesProduct(item, query, identity, product) {
  const title = item.title;
  if (
    typeof title !== "string" ||
    !item.buyingOptions?.includes("FIXED_PRICE") ||
    unusable.test(title)
  )
    return false;
  const id = String(item.conditionId);
  if (query.kind === "used" ? !usedConditions.includes(id) : id !== "1000")
    return false;
  const match = identity.exec(title);
  if (!storageMatches(query, title)) return false;
  if (query.kind === "parts")
    return exactVariant(title, match) && componentListing(item);
  if (partName.test(title) || accessory.test(title)) return false;
  if (query.kind === "alternatives") {
    if (!product || match) return false;
    // Products sharing a category need not have a common model token. Restrict
    // generic speaker searches (which do not use a single eBay category).
    return product !== products.speaker || /\bspeakers?\b/i.test(title);
  }
  return sameDevice(title, match);
}

export function selectOffers(items, query, product = productFor(query)) {
  const identity = modelPattern(query.model);
  if (!identity) return [];
  const offers = [];
  const seen = new Set();
  for (const item of items) {
    if (!item || !matchesProduct(item, query, identity, product)) continue;
    const amount = item.price?.value;
    const currency = item.price?.currency;
    if (
      typeof amount !== "string" ||
      !/^\d+(?:\.\d+)?$/.test(amount) ||
      !Number.isFinite(Number(amount)) ||
      Number(amount) <= 0 ||
      !/^[A-Z]{3}$/.test(currency ?? "")
    )
      continue;
    let link;
    try {
      link = new URL(item.itemWebUrl);
    } catch {
      continue;
    }
    if (
      link.protocol !== "https:" ||
      !["www.ebay.com", "ebay.com"].includes(link.hostname) ||
      link.username ||
      link.password ||
      link.port ||
      !link.pathname.startsWith("/itm/")
    )
      continue;
    const key = item.itemId ?? link.pathname;
    if (seen.has(key)) continue;
    seen.add(key);
    offers.push({
      title: item.title,
      price: Number(amount),
      currency,
      url: link.href,
      source: "eBay 미국",
    });
    if (offers.length === 5) break;
  }
  return offers;
}

// Resolve a broad local type ("생활가전", "기타") from the provider's leaf
// category for an actual matching whole product before looking for alternatives.
function referenceProduct(items, query) {
  const identity = modelPattern(query.model);
  for (const item of items) {
    if (
      !identity?.test(item?.title ?? "") ||
      unusable.test(item.title) ||
      accessory.test(item.title) ||
      partName.test(item.title)
    )
      continue;
    const leaf = item.categories?.find((category) =>
      item.leafCategoryIds?.includes(category.categoryId),
    );
    if (
      !leaf ||
      !/^\d+$/.test(leaf.categoryId) ||
      typeof leaf.categoryName !== "string" ||
      !leaf.categoryName.trim() ||
      /parts|accessor|other |supplies|component|bundle/i.test(leaf.categoryName)
    )
      continue;
    return { category: leaf.categoryId, keyword: clean(leaf.categoryName) };
  }
  return null;
}

async function usedAtEra(query, fetcher, primaryStatus) {
  try {
    const response = await fetcher(eraEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `query UsedProducts($term: String!) {
          products(first: 16, query: $term) {
            nodes { title description onlineStoreUrl variants(first: 6) {
              nodes { id title availableForSale price { amount currencyCode } }
            } }
          }
        }`,
        variables: { term: 'title:"' + query.model + '"' },
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error("Store unavailable");
    const data = await response.json();
    const products = data.data?.products?.nodes;
    if (data.errors?.length || !Array.isArray(products))
      throw new Error("Invalid store response");
    const offers = [];
    const identity = modelPattern(query.model);
    for (const product of products) {
      const text = product.description?.slice(0, 420) ?? "";
      if (
        !/\b(?:tested used and working|condition\s*:\s*used)\b/i.test(text) ||
        /refurbish|open[ -]box|new in box|missing (?:keys|parts)|power on only|further testing/i.test(
          product.title + " " + text,
        ) ||
        unusable.test(text)
      )
        continue;
      if (!sameDevice(product.title, identity?.exec(product.title))) continue;
      let link;
      try {
        link = new URL(product.onlineStoreUrl);
      } catch {
        continue;
      }
      if (
        link.origin !== "https://retail.era.ca" ||
        !link.pathname.startsWith("/products/") ||
        link.username ||
        link.password
      )
        continue;
      for (const variant of product.variants?.nodes ?? []) {
        if (
          !compatibleVariantOption(variant.title, query) ||
          !storageMatches(query, product.title, variant.title)
        )
          continue;
        const price = Number(variant.price?.amount);
        const currency = variant.price?.currencyCode;
        if (
          !variant.availableForSale ||
          !Number.isFinite(price) ||
          price <= 0 ||
          !/^[A-Z]{3}$/.test(currency ?? "")
        )
          continue;
        let title = product.title;
        const variantId = /^gid:\/\/shopify\/ProductVariant\/(\d+)$/.exec(
          variant.id,
        );
        if (variant.title && variant.title !== "Default Title") {
          if (!variantId) continue;
          title += " · " + variant.title;
          link.searchParams.set("variant", variantId[1]);
        }
        offers.push({
          title,
          price,
          currency,
          url: link.href,
          source: "ERA 캐나다",
        });
        if (offers.length === 5) break;
      }
      if (offers.length === 5) break;
    }
    return json("ok", offers, new Date().toISOString(), 200, {
      provider: "era",
      primaryStatus,
    });
  } catch {
    return json("unavailable", [], null, 502, {
      provider: "era",
      primaryStatus,
    });
  }
}

function json(
  status,
  offers = [],
  fetchedAt = null,
  httpStatus = 200,
  metadata = {},
) {
  return Response.json(
    { status, offers, fetchedAt, ...metadata },
    {
      status: httpStatus,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

export function makeMarketHandler({
  fetcher = fetch,
  env = (key) => globalThis.Netlify?.env.get(key) ?? process.env[key],
} = {}) {
  let token,
    expiry = 0,
    refreshing;
  async function refreshToken(id, secret) {
    const response = await fetcher(tokenEndpoint, {
      method: "POST",
      headers: {
        Authorization:
          "Basic " + Buffer.from(id + ":" + secret).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        scope: "https://api.ebay.com/oauth/api_scope",
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Provider authorization unavailable");
    const data = await response.json();
    if (
      typeof data.access_token !== "string" ||
      !data.access_token ||
      !(data.expires_in > 0)
    )
      throw new Error("Invalid token response");
    token = data.access_token;
    expiry = Date.now() + (data.expires_in - 60) * 1000;
    return token;
  }
  return async (request) => {
    if (request.method !== "GET") return json("invalid", [], null, 405);
    const query = readMarketQuery(request.url);
    if (!query) return json("invalid", [], null, 400);
    const id = env("EBAY_CLIENT_ID"),
      secret = env("EBAY_CLIENT_SECRET");
    if (!id || !secret)
      return query.kind === "used"
        ? usedAtEra(query, fetcher, "unconfigured")
        : json("unconfigured", [], null, 503);
    try {
      if (!token || expiry < Date.now()) {
        refreshing ??= refreshToken(id, secret).finally(() => {
          refreshing = undefined;
        });
        await refreshing;
      }
      const signal = AbortSignal.timeout(8000);
      async function browse(url) {
        const response = await fetcher(url, {
          headers: {
            Authorization: "Bearer " + token,
            "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
          },
          signal,
        });
        if (!response.ok) {
          if (response.status === 401) {
            token = undefined;
            expiry = 0;
          }
          throw new Error("Provider search unavailable");
        }
        const data = await response.json();
        if (!Array.isArray(data.itemSummaries) && data.total !== 0)
          throw new Error("Invalid search response");
        return data.itemSummaries ?? [];
      }
      let product = productFor(query);
      if (query.kind === "alternatives" && !product) {
        const reference = buildSearch({ ...query, kind: "used" });
        reference.searchParams.set(
          "filter",
          "buyingOptions:{FIXED_PRICE},deliveryCountry:KR,conditionIds:{1000|3000|4000|5000|6000}",
        );
        product = referenceProduct(await browse(reference), query);
        if (!product) return json("ok", [], new Date().toISOString());
      }
      const items = await browse(buildSearch(query, product));
      return json(
        "ok",
        selectOffers(items, query, product),
        new Date().toISOString(),
      );
    } catch {
      return query.kind === "used"
        ? usedAtEra(query, fetcher, "unavailable")
        : json("unavailable", [], null, 502);
    }
  };
}

export default makeMarketHandler();
