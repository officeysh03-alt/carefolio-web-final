import assert from "node:assert/strict";
import test from "node:test";
import { makeRefurbHandler } from "../netlify/functions/keychron-refurb.mjs";
import { makeDemo } from "../src/domain.ts";
import {
  catalogForDevice,
  hasLiveCatalogForDevice,
  refreshCatalogForDevice,
} from "../src/product-catalog.ts";

const audio = {
  category: "audio",
  brand: "기타",
  name: "내 헤드셋",
  model: "WH-1000XM5",
} as const;
const keyboard = {
  category: "keyboard",
  brand: "기타",
  name: "이름에만 남긴 비공개 메모",
  model: "K380",
} as const;
const handle = "attack-shark-x87-tri-mode-gasket-mechanical-keyboard";

test("AirPods Pro 2 sample and official earbud numbers resolve to the same Korean replacement tips", () => {
  const sample = makeDemo("2026-12-06").find(
    (d) => d.model === "AirPods Pro 2 · A3047",
  );
  assert.ok(sample);
  const expected = catalogForDevice({
    ...sample,
    model: "AirPods Pro 2",
  }).parts;
  assert.equal(expected.length, 1);
  assert.equal(expected[0].price, 19000);
  assert.equal(
    expected[0].url,
    "https://www.apple.com/kr/shop/product/mc4v4fe/a",
  );
  assert.deepEqual(catalogForDevice(sample).parts, expected);
  for (const code of ["A3047", "A3048", "A3049", "A2931", "A2699", "A2698"]) {
    for (const model of [
      code,
      `에어팟 프로 2세대 (${code})`,
      `Apple AirPods Pro 2 · ${code}`,
    ]) {
      assert.deepEqual(
        catalogForDevice({ ...sample, model }).parts,
        expected,
        model,
      );
    }
  }
  assert.deepEqual(
    catalogForDevice({ ...sample, model: "에어팟 프로 2세대 이어폰" }).parts,
    expected,
  );
});

test("AirPods tips exclude cases, mismatched generations, unfamiliar numbers and non-Apple devices", () => {
  const device = { ...audio, brand: "Apple", name: "AirPods Pro 2" } as const;
  for (const model of [
    "AirPods Pro 3 · A3047",
    "AirPods Pro 2 · A3063",
    "AirPods Pro 2 (A2084)",
    "AirPods Pro 2 · A9999",
    "AirPods 2 · A3047",
    "AirPods Pro 2 케이스 A3047",
    "AirPods Pro 2 (A3047) 호환 이어팁",
    "A2968",
    "A2700",
    "A2084",
    "A3063",
  ]) {
    assert.deepEqual(catalogForDevice({ ...device, model }).parts, [], model);
  }
  assert.deepEqual(
    catalogForDevice({ ...device, brand: "기타", model: "A3047" }).parts,
    [],
  );
  assert.deepEqual(
    catalogForDevice({ ...device, category: "laptop", model: "A3047" }).parts,
    [],
  );
  assert.deepEqual(
    catalogForDevice({
      ...device,
      brand: "Samsung",
      model: "AirPods Pro 2 · A3047",
    }).parts,
    [],
  );
});

test("domestic refurbished quotes require exactly the matched store model, available inventory and KRW", async () => {
  const req = new Request(
    "https://carefolio.test/.netlify/functions/keychron-refurb?model=b6pro",
  );
  const product = {
    "@type": "Product",
    name: "[리퍼브] 키크론 B6 PRO 4in1",
    offers: {
      "@type": "Offer",
      availability: "https://schema.org/InStock",
      price: 39800,
      priceCurrency: "KRW",
      url: "https://shop.keychron.kr/shop_view/?idx=666",
    },
  };
  const get = makeRefurbHandler(async (url) => {
    assert.equal(url, "https://shop.keychron.kr/refurb-keyboard/?idx=666");
    return new Response(
      '<script type="application/ld+json">' +
        JSON.stringify(product) +
        "</script>",
      { headers: { "Content-Type": "text/html" } },
    );
  });
  assert.equal((await (await get(req)).json()).refurbished[0].price, 39800);
  product.offers.availability = "http://schema.org/OutOfStock";
  assert.deepEqual((await (await get(req)).json()).refurbished, []);
  product.name = "[리퍼브] 키크론 B6 PRO MAX 4in1";
  assert.equal((await get(req)).status, 502);
  product.name = "[리퍼브] 키크론 B6 PRO 4in1";
  product.offers.url = "https://shop.keychron.kr/shop_view/?idx=888";
  assert.equal((await get(req)).status, 502);
  assert.equal(
    (await get(new Request(req.url.replace("b6pro", "not-a-model")))).status,
    400,
  );
});

test("a failed store keeps the other domestic result and its original check date", async () => {
  const device = { ...keyboard, name: "키크론 사무용", model: "B6 PRO" };
  const refurb = {
    title: "B6 PRO 리퍼",
    price: 39800,
    source: "키크론 한국 공식몰",
    url: "https://shop.keychron.kr/refurb-keyboard/?idx=666",
    checkedAt: "2026-12-02",
    note: "",
  };
  const result = await refreshCatalogForDevice(
    device,
    undefined,
    async (url) => {
      if (String(url).startsWith("https://attackshark"))
        return new Response(null, { status: 503 });
      assert.equal(url, "/.netlify/functions/keychron-refurb?model=b6pro");
      return Response.json({ refurbished: [refurb] });
    },
  );
  assert.deepEqual(result.refurbished, [refurb]);
  assert.deepEqual(result.unavailableSources, ["ATTACK SHARK 한국 스토어"]);
  const noRefurb = await refreshCatalogForDevice(
    device,
    undefined,
    async (url) =>
      String(url).startsWith("https://attackshark")
        ? Response.json({ data: { p0: null } })
        : new Response(null, { status: 503 }),
  );
  assert.deepEqual(noRefurb.unavailableSources, ["키크론 한국 공식몰"]);
});

test("official references match the device, connector family and generation", () => {
  assert.equal(catalogForDevice(audio).parts[0].price, 36000);
  assert.equal(
    catalogForDevice({ ...audio, model: "WF-1000XM5" }).parts[0].price,
    110000,
  );
  assert.equal(
    catalogForDevice({ ...audio, model: "소니 WH‑1000XM5 헤드폰" }).parts
      .length,
    1,
  );
  assert.equal(
    catalogForDevice({ ...audio, model: "WH-1000XM5 호환 케이스" }).parts
      .length,
    0,
  );
  assert.equal(catalogForDevice({ ...audio, brand: "Apple" }).parts.length, 0);
  assert.equal(
    catalogForDevice({ ...audio, model: "AirPods Pro 3" }).parts.length,
    0,
  );
  assert.equal(
    catalogForDevice({ ...audio, model: "에어팟 프로 2세대" }).parts[0].price,
    19000,
  );
  assert.equal(
    catalogForDevice({ ...keyboard, model: "Magic Keyboard" }).alternatives
      .length,
    0,
  );
});

test("product lookup sends public handles only and quotes an in-stock KRW variant", async () => {
  const result = await refreshCatalogForDevice(
    keyboard,
    undefined,
    async (url, options) => {
      assert.equal(url, "https://attackshark.kr/api/2026-10/graphql.json");
      assert.equal(options?.credentials, "omit");
      const body = String(options?.body);
      assert.ok(body.includes(handle));
      assert.ok(!body.includes(keyboard.name));
      assert.ok(!body.includes(keyboard.model));
      return Response.json({
        data: {
          p0: {
            handle,
            title: "테스트 키보드",
            variants: {
              nodes: [
                {
                  title: "품절",
                  availableForSale: false,
                  price: { amount: "1", currencyCode: "KRW" },
                },
                {
                  title: "외화",
                  availableForSale: true,
                  price: { amount: "1", currencyCode: "USD" },
                },
                {
                  title: "검정",
                  availableForSale: true,
                  price: { amount: "58000.0", currencyCode: "KRW" },
                },
              ],
            },
          },
        },
      });
    },
  );
  assert.equal(result.alternatives[0].price, 58000);
  assert.match(result.alternatives[0].note, /검정/);
  assert.match(result.alternatives[0].checkedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(result.parts, []);
});

test("an unknown audio form factor, sold-out offer or failed lookup cannot fabricate a price", async () => {
  const speaker = { ...audio, model: "스피커", name: "내 스피커" };
  assert.equal(hasLiveCatalogForDevice(speaker), false);
  assert.deepEqual(
    await refreshCatalogForDevice(speaker, undefined, () => {
      throw new Error("unexpected request");
    }),
    { parts: [], alternatives: [] },
  );
  const missing = await refreshCatalogForDevice(keyboard, undefined, async () =>
    Response.json({ data: { p0: null } }),
  );
  assert.deepEqual(missing.alternatives, []);
  await assert.rejects(
    refreshCatalogForDevice(
      keyboard,
      undefined,
      async () => new Response(null, { status: 503 }),
    ),
  );
  const canceled = AbortSignal.abort();
  await assert.rejects(
    refreshCatalogForDevice(keyboard, canceled, async (_, init) => {
      init?.signal?.throwIfAborted();
      return Response.json({});
    }),
  );
});
