import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildSearch,
  makeMarketHandler,
  readMarketQuery,
  selectOffers,
} from "../netlify/functions/market-lookup.mjs";

const base = "https://carefolio.example/.netlify/functions/market-lookup";
function request(kind = "used", model = "MX Keys", category = "keyboard") {
  const url = new URL(base);
  url.search = new URLSearchParams({ kind, model, category, brand: "기타" });
  return new Request(url);
}
function listing(id, title, changes = {}) {
  return {
    itemId: String(id),
    title,
    conditionId: "3000",
    buyingOptions: ["FIXED_PRICE"],
    price: { value: "48.95", currency: "USD" },
    itemWebUrl: "https://www.ebay.com/itm/" + id,
    ...changes,
  };
}
const asNew = { conditionId: "1000" };
const env = () => "test-key";

test("used equipment and its spare parts respect model suffixes and reject a sibling model", () => {
  for (const [model, category, wrong, right] of [
    [
      "iPhone 15",
      "phone",
      [
        "iPhone 15 Pro",
        "iPhone 15 (Pro Max)",
        "iPhone 15/15 Pro",
        "iPhone 15 128GB Pro",
        "iPhone 15, 15 Plus",
        "iPhone 15 – Pro",
        "iPhone 15 and iPhone 15 Pro",
      ],
      "iPhone 15",
    ],
    [
      "iPhone 15 Pro",
      "phone",
      ["iPhone 15 Pro Max", "iPhone 15", "iPhone 15 Plus"],
      "iPhone 15 Pro",
    ],
    [
      "MX Keys",
      "keyboard",
      ["MX Keys Mini", "MX Keys (S)", "MX Keys-S", "MX Keys for Mac"],
      "MX Keys",
    ],
    [
      "MX Keys Mini",
      "keyboard",
      ["MX Keys", "MX Keys S", "MX Keys Mini for Mac"],
      "MX Keys Mini",
    ],
  ]) {
    for (const kind of ["used", "parts"]) {
      const query = readMarketQuery(request(kind, model, category).url);
      const items = [...wrong, right].map((name, i) =>
        listing(
          i + 1,
          kind === "used"
            ? name
            : "Replacement " +
                (category === "phone" ? "battery" : "keycap") +
                " for " +
                name,
          kind === "used" ? {} : asNew,
        ),
      );
      assert.deepEqual(
        selectOffers(items, query).map((o) => o.title),
        [items.at(-1).title],
        kind + " " + model,
      );
    }
  }
  const used = readMarketQuery(request("used", "iPad Pro", "tablet").url);
  assert.deepEqual(
    selectOffers(
      [
        listing(1, "Magic Keyboard for Apple iPad Pro"),
        listing(2, "iPad Pro 호환 거치대"),
        listing(3, "iPad Pro compatible tablet stand"),
      ],
      used,
    ),
    [],
  );
  const parts = readMarketQuery(request("parts", "iPhone 15", "phone").url);
  assert.deepEqual(
    selectOffers(
      [
        listing(1, "Protective Case for iPhone 15 battery", asNew),
        listing(2, "iPhone 15 screen protector and LCD screen film", asNew),
      ],
      parts,
    ),
    [],
  );
});

test("selected or embedded storage filters out conflicting and ambiguous configurations", () => {
  const url = new URL(request("used", "iPhone 15", "phone").url);
  url.searchParams.set("storageGB", "128");
  const query = readMarketQuery(url.href);
  const embedded = readMarketQuery(
    request("used", "iPhone 15 128 GB", "phone").url,
  );
  assert.deepEqual(embedded, query);
  assert.equal(buildSearch(query).searchParams.get("q"), "iPhone 15 128GB");
  const items = [
    "iPhone 15 256GB",
    "iPhone 15 128/256GB",
    "iPhone 15 128GB / 256GB",
    "iPhone 15",
    "iPhone 15 128GB RAM",
    "iPhone 15 Black 128GB",
  ].map((s, i) => listing(i, s));
  assert.deepEqual(
    selectOffers(items, query).map((o) => o.title),
    ["iPhone 15 Black 128GB"],
  );
  url.searchParams.set("model", "iPhone 15 256GB");
  assert.equal(readMarketQuery(url.href), null);
  url.searchParams.set("storageGB", "0");
  assert.equal(readMarketQuery(url.href), null);
  const parts = readMarketQuery(
    request("parts", "iPhone 15 128GB", "phone").url,
  );
  const components = [
    "Replacement logic board for iPhone 15 256GB",
    "Replacement logic board for iPhone 15",
    "Replacement logic board for iPhone 15 128GB",
    "Replacement display assembly for iPhone 15",
  ].map((s, i) => listing(i, s, asNew));
  assert.deepEqual(
    selectOffers(components, parts).map((o) => o.title),
    [
      "Replacement logic board for iPhone 15 128GB",
      "Replacement display assembly for iPhone 15",
    ],
  );
  const laptop = readMarketQuery(
    request("used", "ThinkPad T14 16GB RAM 512GB SSD", "laptop").url,
  );
  assert.equal(laptop.storageGB, 512);
  assert.deepEqual(
    selectOffers(
      [
        listing(1, "ThinkPad T14 16GB RAM 512GB SSD"),
        listing(2, "ThinkPad T14 512 GB RAM 1TB SSD"),
      ],
      laptop,
    ).map((o) => o.title),
    ["ThinkPad T14 16GB RAM 512GB SSD"],
  );
});

test("a tokenless seller option price belongs only to the requested storage and model edition", async () => {
  const makeVariant = (i, title) => ({
    id: "gid://shopify/ProductVariant/" + i,
    title,
    availableForSale: true,
    price: { amount: "120", currencyCode: "CAD" },
  });
  const product = {
    title: "iPhone 15",
    description: "Tested Used and working.",
    onlineStoreUrl: "https://retail.era.ca/products/iphone-15",
    variants: {
      nodes: [
        makeVariant(1, "256GB / Blue"),
        makeVariant(2, "128GB / Pro"),
        makeVariant(3, "128GB / Black"),
      ],
    },
  };
  const handler = makeMarketHandler({
    env: () => "",
    fetcher: async () =>
      Response.json({ data: { products: { nodes: [product] } } }),
  });
  const data = await (
    await handler(request("used", "iPhone 15 128GB", "phone"))
  ).json();
  assert.deepEqual(
    data.offers.map((o) => [o.title, o.url]),
    [
      [
        "iPhone 15 · 128GB / Black",
        "https://retail.era.ca/products/iphone-15?variant=3",
      ],
    ],
  );
});

test("provider query uses Korea, marketplace listing condition and category; unrelated fields stay local", () => {
  const url = new URL(request("used", "아이폰 15", "phone").url);
  url.searchParams.set("serial", "private");
  const search = buildSearch(readMarketQuery(url.href));
  assert.equal(search.searchParams.get("q"), "iPhone 15");
  assert.equal(search.searchParams.get("category_ids"), "9355");
  assert.match(search.searchParams.get("filter"), /deliveryCountry:KR/);
  assert.match(search.searchParams.get("filter"), /3000\|4000\|5000\|6000/);
  assert.ok(!search.href.includes("private"));
  assert.equal(
    buildSearch(readMarketQuery(request("parts").url)).searchParams.get(
      "category_ids",
    ),
    null,
  );
});

test("used offers must name the model and a working used fixed-price item and keep the actual currency", () => {
  const query = readMarketQuery(request().url);
  const items = [
    listing(1, "Logitech MX Keys Wireless Keyboard"),
    listing(1, "Logitech MX Keys Wireless Keyboard"),
    listing(2, "Logitech MX Keys Mini"),
    listing(3, "Logitech MX Keys S"),
    listing(4, "Logitech MX Keys", asNew),
    listing(5, "Logitech MX Keys", { conditionId: "7000" }),
    listing(6, "MX Keys", { buyingOptions: ["AUCTION"] }),
    listing(7, "MX Keys keycaps"),
    listing(8, "MX Keys", { price: { value: "unknown", currency: "USD" } }),
    listing(9, "MX Keys", { itemWebUrl: "https://example.com/itm/8" }),
    listing(10, "Logitech MX Keys", {
      price: { value: "39.99", currency: "CAD" },
    }),
    listing(11, "Logitech MX Keys for parts"),
  ];
  const offers = selectOffers(items, query);
  assert.equal(offers.length, 2);
  assert.deepEqual(
    offers.map(({ price, currency }) => [price, currency]),
    [
      [48.95, "USD"],
      [39.99, "CAD"],
    ],
  );
  const phone = readMarketQuery(request("used", "iPhone 15", "phone").url);
  assert.equal(
    selectOffers(
      [listing(1, "iPhone 15 Pro Max"), listing(2, "iPhone 15 128GB")],
      phone,
    ).length,
    1,
  );
});

test("parts use explicit new model-specific components and exclude entire devices, accessories and repair services", () => {
  const query = readMarketQuery(request("parts", "WH-1000XM5", "audio").url);
  const leaves = { leafCategoryIds: ["112529"] };
  const items = [
    listing(1, "Replacement Ear Pads for Sony WH1000XM5", asNew),
    listing(2, "Sony WH-1000XM5 headphones with new ear pads", asNew),
    listing(3, "Sony headphones with replacement battery for WH1000XM5", {
      ...asNew,
      ...leaves,
    }),
    listing(4, "Replacement Ear Pads for Sony WH1000XM50", asNew),
    listing(5, "Case for WH-1000XM5", asNew),
    listing(6, "Sony WH-1000XM5 Ear Pads Repair Service", asNew),
    listing(7, "Replacement Ear Pads for Sony WH1000XM5"),
  ];
  assert.deepEqual(
    selectOffers(items, query).map((o) => o.url),
    ["https://www.ebay.com/itm/1"],
  );
});

test("recommendations are other new products in the requested category", () => {
  const query = readMarketQuery(request("alternatives", "MX Keys").url);
  const search = buildSearch(query);
  assert.equal(search.searchParams.get("category_ids"), "33963");
  assert.equal(search.searchParams.get("q"), "computer keyboard");
  assert.match(search.searchParams.get("filter"), /conditionIds:\{1000\}/);
  const items = [
    listing(1, "Logitech MX Keys", asNew),
    listing(2, "Example Mechanical Keyboard", asNew),
    listing(3, "USB cable", asNew),
    listing(4, "Example Mechanical Keyboard"),
  ];
  assert.deepEqual(
    selectOffers(items, query).map((o) => o.title),
    ["Example Mechanical Keyboard"],
  );
});

test("provider setup, bad input, unavailable upstream and a successful empty search have distinct results", async () => {
  let count = 0;
  const missing = makeMarketHandler({
    env: () => "",
    fetcher: () => {
      throw new Error("must not fetch");
    },
  });
  assert.equal(
    (await (await missing(request("alternatives"))).json()).status,
    "unconfigured",
  );
  assert.equal((await missing(request("other"))).status, 400);
  assert.equal((await missing(request("used", ";"))).status, 400);
  assert.equal(
    (await missing(new Request(base, { method: "POST" }))).status,
    405,
  );
  const handler = makeMarketHandler({
    env,
    fetcher: async (url, options) => {
      if (String(url).includes("/oauth2/")) {
        count++;
        assert.match(options.headers.Authorization, /^Basic /);
        return Response.json({
          access_token: "fake-access-token",
          expires_in: 7200,
        });
      }
      assert.equal(options.headers.Authorization, "Bearer fake-access-token");
      assert.equal(options.headers["X-EBAY-C-MARKETPLACE-ID"], "EBAY_US");
      if (String(url).includes("fail"))
        return new Response(null, { status: 429 });
      if (String(url).includes("invalid")) return Response.json({});
      return Response.json({ total: 0 });
    },
  });
  const [one, two] = await Promise.all([
    handler(request()),
    handler(request()),
  ]);
  assert.equal(count, 1);
  assert.deepEqual((await one.json()).offers, []);
  assert.match((await two.json()).fetchedAt, /^\d{4}-/);
  assert.equal(
    (await (await handler(request("used", "fail"))).json()).status,
    "unavailable",
  );
  assert.equal(
    (await (await handler(request("used", "invalid"))).json()).status,
    "unavailable",
  );
});

test("broad appliance type resolves its leaf from a matching listing before requesting other models", async () => {
  const calls = [];
  const handler = makeMarketHandler({
    env,
    fetcher: async (url) => {
      if (String(url).includes("/oauth2/"))
        return Response.json({ access_token: "fake", expires_in: 7200 });
      calls.push(new URL(url));
      if (calls.length === 1)
        return Response.json({
          itemSummaries: [
            listing(1, "Spare battery for EX-V4 vacuum", {
              categories: [{ categoryId: "100", categoryName: "Batteries" }],
              leafCategoryIds: ["100"],
            }),
            listing(2, "Example EX-V4 vacuum", {
              categories: [
                { categoryId: "999", categoryName: "Vacuum Cleaners" },
              ],
              leafCategoryIds: ["999"],
            }),
          ],
        });
      return Response.json({
        itemSummaries: [listing(3, "Example EX-V6 vacuum", asNew)],
      });
    },
  });
  const response = await (
    await handler(request("alternatives", "EX-V4", "appliance"))
  ).json();
  assert.equal(calls[1].searchParams.get("category_ids"), "999");
  assert.equal(response.offers[0].title, "Example EX-V6 vacuum");
});

test("tokenless Canadian retail fallback keeps only available explicitly used units of the matched model", async () => {
  const variant = {
    id: "gid://shopify/ProductVariant/42",
    title: "Default Title",
    availableForSale: true,
    price: { amount: "35.00", currencyCode: "CAD" },
  };
  const product = {
    title: "Dell Keyboard Model: KB7221Wt",
    description: "Tested Used and working.",
    onlineStoreUrl: "https://retail.era.ca/products/dell-keyboard",
    variants: { nodes: [variant] },
  };
  const products = [
    product,
    { ...product, description: "Open box. New unit." },
    { ...product, description: "Refurbished unit. Condition: Used." },
    { ...product, description: "Condition: Used. For parts only." },
    { ...product, title: "Travel bag for Dell KB7221Wt" },
    {
      ...product,
      variants: { nodes: [{ ...variant, availableForSale: false }] },
    },
    { ...product, title: "Dell KB7221WtS" },
    { ...product, onlineStoreUrl: "https://example.com/products/elsewhere" },
  ];
  const handler = makeMarketHandler({
    env: () => "",
    fetcher: async (url, init) => {
      assert.equal(new URL(url).hostname, "retail.era.ca");
      assert.equal(init.headers.Authorization, undefined);
      assert.equal(JSON.parse(init.body).variables.term, 'title:"KB7221Wt"');
      return Response.json({ data: { products: { nodes: products } } });
    },
  });
  const data = await (await handler(request("used", "KB7221Wt"))).json();
  assert.equal(data.provider, "era");
  assert.equal(data.primaryStatus, "unconfigured");
  assert.deepEqual(data.offers, [
    {
      title: product.title,
      price: 35,
      currency: "CAD",
      url: product.onlineStoreUrl,
      source: "ERA 캐나다",
    },
  ]);
});

test("a failed eBay call can use ERA, but a store failure is not reported as an empty market", async () => {
  const handler = makeMarketHandler({
    env,
    fetcher: async (url) =>
      String(url).includes("retail.era.ca")
        ? Response.json({ data: { products: { nodes: [] } } })
        : new Response(null, { status: 503 }),
  });
  const data = await (await handler(request())).json();
  assert.equal(data.status, "ok");
  assert.equal(data.primaryStatus, "unavailable");
  assert.deepEqual(data.offers, []);
  const unavailable = makeMarketHandler({
    env: () => "",
    fetcher: async () =>
      Response.json({ errors: [{ message: "unavailable" }] }),
  });
  assert.equal(
    (await (await unavailable(request())).json()).status,
    "unavailable",
  );
});
