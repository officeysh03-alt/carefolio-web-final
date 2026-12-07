import test from "node:test";
import assert from "node:assert/strict";
import { recommendResalePrice, reusableDeviceReferences, usableResaleComparable } from "../src/resale-estimate.ts";
import { researchItem, researchKey } from "../src/product-research.ts";
import { defaultSettings, validateBackup, type Device } from "../src/domain.ts";
import { defaultProfile, type ResaleCondition } from "../src/profile.ts";
import type { ReferencePrice } from "../src/reference-prices.ts";
import type { Research } from "../src/product-research.ts";

const today = "2026-12-02";
const phone: Device = {
  name: "내 휴대폰",
  model: "Galaxy S24",
  brand: "Samsung",
  category: "phone",
  id: "device",
  country: "대한민국",
  condition: "new",
  purchaseDate: "2025-05-05",
  price: 900000,
  store: "",
  serial: "",
  warranty: [],
  repairs: [],
};
function device(condition: ResaleCondition): Device {
  return {
    ...phone,
    profile: {
      ...defaultProfile,
      grade: "good",
      storageGB: 128,
      resaleCondition: condition,
    },
  };
}
function ref(
  id: string,
  price: number,
  changes: Partial<ReferencePrice> = {},
): ReferencePrice {
  return {
    id,
    model: phone.model,
    storageGB: 128,
    grade: "good",
    kind: "sold",
    operation: "working",
    price,
    sourceUrl: "https://market.example.com/products/" + id,
    source: "가상 확인 자료",
    observedAt: today,
    ...changes,
  };
}
const refs = [ref("a", 90000), ref("b", 100000), ref("c", 110000)];

test("a selected source-backed comparison keeps its check date and invalidates stale or changed evidence", () => {
  const d = device({level:"functional", repairCostWon: 30000});
  const source = ref("selected", 100000, {observedAt:"2026-11-30"});
  const ineligible = [ref("sample", 1, {sample:true}), ref("old", 1, {observedAt:"2026-10-01"}), ref("wrong", 1, {storageGB:256}), ref("broken", 1, {operation:"broken"}), ref("buyback", 1, {kind:"buyback"})];
  assert.deepEqual(reusableDeviceReferences(d, [source,...ineligible],today).map(r=>r.id), [source.id]);
  d.profile!.resaleComparable = {identityKey:researchKey(researchItem(d)!),grade:"good",priceWon:source.price,checkedAt:source.observedAt,referenceId:source.id};
  assert.equal(usableResaleComparable(d,[source],today)?.checkedAt, "2026-11-30");
  const r = recommendResalePrice(d,[source],undefined,today,usableResaleComparable(d,[source],today)?.priceWon);
  assert.equal(ready(r).suggested, 70000);
  for (const set of [[], [{...source,price:200000}], [source,{...source,id:"conflict",operation:"broken" as const}], [source,{...source,id:"later",observedAt:today,operation:"broken" as const}]]) assert.equal(usableResaleComparable(d,set,today),undefined);
  assert.equal(usableResaleComparable(d,[source],"2027-01-01"),undefined);
});

test("restored references preserve operating condition and legacy prices remain unverified", () => {
  const restored = validateBackup({
    version: 1, settings: defaultSettings, seeded: true, devices: [],
    referencePrices: [refs[0], { ...refs[1], operation: "impaired" }, { ...refs[2], operation: undefined }],
  }).referencePrices!;
  assert.deepEqual(restored.map(item => item.operation), ["working", "impaired", "unknown"]);
  assert.equal(recommendResalePrice(device({level: "functional", repairCostWon: 30000}), restored, undefined, today).status, "insufficient");
});

test("only explicitly working comparables qualify, including the latest observation for a repeated URL", () => {
  const d = device({ level: "functional", repairCostWon: 30000 });
  for (const operation of [undefined, "unknown", "impaired", "broken"] as const) {
    const faulty = refs.map(item => ({ ...item, operation }));
    assert.equal(recommendResalePrice(d, faulty, undefined, today).status, "insufficient");
    assert.equal(recommendResalePrice(d, [refs[0], refs[1], faulty[2]], undefined, today).status, "insufficient");
  }
  const moreFaulty = [ref("fault1", 1, { operation: "impaired" }), ref("fault2", 2, { operation: "broken" })];
  assert.equal(ready(recommendResalePrice(d, [...moreFaulty, ...refs], undefined, today)).suggested, 70000);
  const corrected = { ...refs[0], id: "subsequent", operation: "broken" as const };
  const older = { ...refs[0], observedAt: "2026-12-01" };
  for (const sameUrl of [[older, corrected], [corrected, refs[0]], [refs[0], corrected], [older, { ...corrected, grade: "damaged" as const }]]) {
    assert.equal(recommendResalePrice(d, [...sameUrl, ...refs.slice(1)], undefined, today).status, "insufficient");
  }
});
function market(
  prices: number[],
  currency = "CAD",
): Research["market"]["used"] {
  return {
    status: "ok",
    fetchedAt: today + "T03:00:00Z",
    offers: prices.map((price, index) => ({
      title: phone.model,
      price,
      currency,
      source: "ERA 캐나다",
      url: "https://store.example.org/item/" + index,
    })),
  };
}
function ready(result: ReturnType<typeof recommendResalePrice>) {
  if (result.status !== "ready") assert.fail(result.message);
  return result;
}
test("an unknown appearance never inherits the price of good devices; foreign memory variants need a known capacity", () => {
  const d = device({ level: "none" });
  d.profile = { ...d.profile!, grade: "unknown" };
  assert.equal(
    recommendResalePrice(d, refs, undefined, today).status,
    "insufficient",
  );
  assert.equal(
    ready(recommendResalePrice(d, refs, undefined, today, 85000)).suggested,
    85000,
  );
  d.profile.storageGB = undefined;
  assert.equal(
    recommendResalePrice(d, [], market([80, 90, 100]), today).status,
    "insufficient",
  );
});
test("recent same-grade domestic sold comparables outrank asks, foreign offers and a manual anchor", () => {
  const data = [
    ...refs,
    ...[10, 15, 20].map((n) => ref("offer-" + n, n, { kind: "listing" })),
    ref("d", 1, { storageGB: 256 }),
    ref("e", 250000, { grade: "fair" }),
    ref("f", 1, { sample: true }),
    ref("g", 1, { observedAt: "2025-01-01" }),
    ref("h", 1, { model: "Galaxy S24 Ultra" }),
    ref("i", 1, { observedAt: "2026-12-03" }),
  ];
  const price = ready(
    recommendResalePrice(
      device({ level: "none" }),
      data,
      market([10, 11, 12]),
      today,
      10,
    ),
  );
  assert.equal(price.currency, "KRW");
  assert.deepEqual(
    [price.low, price.suggested, price.high],
    [95000, 100000, 105000],
  );
  assert.equal(price.sampleCount, 3);
  assert.match(price.basisLabel, /거래 완료/);
});
test("the confirmed repair quote is subtracted once; a free repair is distinct from an unknown repair cost", () => {
  const price = ready(
    recommendResalePrice(
      device({ level: "functional", repairCostWon: 30000 }),
      refs,
      undefined,
      today,
    ),
  );
  assert.deepEqual(
    [price.baseline, price.deduction, price.suggested, price.low, price.high],
    [100000, 30000, 70000, 65000, 75000],
  );
  assert.equal(
    ready(
      recommendResalePrice(
        device({ level: "functional", repairCostWon: 0 }),
        refs,
        undefined,
        today,
      ),
    ).suggested,
    100000,
  );
  assert.equal(
    recommendResalePrice(
      device({ level: "functional" }),
      refs,
      undefined,
      today,
    ).status,
    "needs-appraisal",
  );
  assert.equal(
    recommendResalePrice(
      device({ level: "functional", repairCostWon: 100000 }),
      refs,
      undefined,
      today,
    ).status,
    "needs-appraisal",
  );
});
test("manual same-model working retail reference yields a single KRW estimate on a keyboard with no storage data", () => {
  const keyboard: Device = {
    ...device({ level: "functional", repairCostWon: 30000 }),
    model: "MX Keys S",
    category: "keyboard",
  };
  keyboard.profile = { ...keyboard.profile!, storageGB: undefined };
  const price = ready(
    recommendResalePrice(keyboard, [], undefined, today, 100000),
  );
  assert.deepEqual(
    [price.currency, price.suggested, price.low, price.high, price.sampleCount],
    ["KRW", 70000, 70000, 70000, 1],
  );
  assert.match(price.message, /1건/);
  const observed = [90000, 100000, 110000].map((n, i) =>
    ref("key-" + i, n, {
      model: "MX Keys S",
      category: "keyboard",
      storageGB: undefined,
    }),
  );
  assert.equal(
    ready(recommendResalePrice(keyboard, observed, undefined, today)).suggested,
    70000,
  );
});
test("cosmetic wear selects lower quartile without charging an unneeded repair or double-discounting a manually matched appearance", () => {
  const d = device({ level: "cosmetic", repairCostWon: 10000 });
  const price = ready(recommendResalePrice(d, refs, undefined, today));
  assert.deepEqual(
    [price.suggested, price.deduction, price.high],
    [95000, 0, 100000],
  );
  assert.equal(
    ready(recommendResalePrice(d, [], undefined, today, 100000)).suggested,
    100000,
  );
});
test("three distinct current used listings of one storefront and currency may provide a foreign estimate", () => {
  const live = market([80, 90, 100]);
  live.offers.push({
    ...live.offers[0],
    url: live.offers[0].url + "?utm_source=tracking",
  });
  const price = ready(
    recommendResalePrice(device({ level: "none" }), [], live, today),
  );
  assert.deepEqual(
    [price.currency, price.sampleCount, price.low, price.suggested, price.high],
    ["CAD", 3, 85, 90, 95],
  );
  assert.match(price.message, /해외/);
  assert.equal(
    recommendResalePrice(
      device({ level: "functional", repairCostWon: 30 }),
      [],
      live,
      today,
    ).status,
    "insufficient",
  );
  live.offers[2] = { ...live.offers[2], currency: "USD" };
  assert.equal(
    recommendResalePrice(device({ level: "none" }), [], live, today).status,
    "insufficient",
  );
});
test("missing condition, ambiguous damaged grade, broken, stale or duplicate offers never produce a price", () => {
  assert.equal(
    recommendResalePrice(phone, refs, undefined, today).status,
    "condition-required",
  );
  assert.equal(
    recommendResalePrice(
      device({ level: "broken", repairCostWon: 1 }),
      refs,
      undefined,
      today,
      999,
    ).status,
    "needs-appraisal",
  );
  const d = device({ level: "none" });
  assert.equal(
    recommendResalePrice({ ...d, model: "" }, refs, undefined, today).status,
    "model-required",
  );
  assert.equal(
    recommendResalePrice(
      { ...d, profile: { ...d.profile!, grade: "damaged" } },
      refs,
      undefined,
      today,
    ).status,
    "condition-required",
  );
  const live = market([90, 100, 120]);
  assert.equal(
    recommendResalePrice(d, [], { ...live, status: "unavailable" }, today)
      .status,
    "insufficient",
  );
  assert.equal(
    recommendResalePrice(
      d,
      [],
      { ...live, fetchedAt: "2026-10-01T00:00:00Z" },
      today,
    ).status,
    "insufficient",
  );
  live.offers[1] = {
    ...live.offers[1],
    url: live.offers[0].url + "?variant=1",
  };
  assert.equal(recommendResalePrice(d, [], live, today).status, "insufficient");
});
