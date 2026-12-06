import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeReferenceModel,
  parseReferencePrices,
  summarizeReferencePrices,
  validateReferencePrice,
  type ReferencePrice,
} from "../src/reference-prices.ts";

// Synthetic fixtures exercise the calculation; these are not collected prices.
const now = "2026-11-11";
const identity = {
  model: "Galaxy S24",
  storageGB: 256,
  grade: "good" as const,
};
function observation(
  id: string,
  overrides: Partial<ReferencePrice> = {},
): ReferencePrice {
  return {
    id,
    ...identity,
    kind: "listing",
    price: 600000,
    source: "단위 검사 가상 자료",
    sourceUrl: `https://market.example.com/items/${id}`,
    observedAt: now,
    ...overrides,
  };
}

test("reference validation returns only independent allowlisted values", () => {
  const input = {
    ...observation("a"),
    unknownField: "discard",
    source: "  테스트 출처  ",
  };
  const result = validateReferencePrice(input);
  assert.notEqual(result, input);
  assert.equal(result.source, "테스트 출처");
  assert.equal(Object.hasOwn(result, "unknownField"), false);
  assert.equal(input.source, "  테스트 출처  ");
  assert.equal(
    validateReferencePrice(observation("max", { price: 1e9 })).price,
    1e9,
  );
});

test("reference validation rejects malformed numeric, enum, date and sample values", () => {
  for (const patch of [
    { price: 0 },
    { price: -1 },
    { price: 1.2 },
    { price: 1e9 + 1 },
    { price: "123" },
    { storageGB: 0 },
    { storageGB: "256" },
    { storageGB: 2.5 },
    { grade: "new" },
    { kind: "estimate" },
    { observedAt: "2026-02-30" },
    { observedAt: "2026-11-1" },
    { sample: "false" },
    { model: "  " },
    { model: "---" },
    { id: "" },
    { source: "" },
    { source: "a".repeat(201) },
  ])
    assert.throws(() =>
      validateReferencePrice({ ...observation("a"), ...patch }),
    );
  for (const value of [
    null,
    [],
    "price",
    new Date(),
    Object.create({ price: 1 }),
  ])
    assert.throws(() => validateReferencePrice(value));
});

test("reference source links reject credentials and local or non-HTTPS hosts", () => {
  for (const sourceUrl of [
    "http://market.example.com/item",
    "javascript:alert(1)",
    "https://user:password@market.example.com/item",
    "https://localhost/item",
    "https://printer.local/item",
    "https://service.internal/item",
    "https://market.test/item",
    "https://127.0.0.1/item",
    "https://2130706433/item",
    "https://0x7f000001/item",
    "https://10.0.0.1/item",
    "https://172.31.0.1/item",
    "https://192.168.0.1/item",
    "https://169.254.169.254/item",
    "https://100.64.0.1/item",
    "https://224.0.0.1/item",
    "https://[::1]/item",
    "https://[fc00::1]/item",
    "https://[::ffff:127.0.0.1]/item",
    "https://[2001:db8::1]/item",
    "/relative/item",
  ])
    assert.throws(
      () => validateReferencePrice(observation("a", { sourceUrl })),
      sourceUrl,
    );
  for (const sourceUrl of [
    "https://market.example.com/item",
    "https://8.8.8.8/item",
    "https://[2606:4700:4700::1111]/item",
  ])
    assert.equal(
      validateReferencePrice(observation("a", { sourceUrl })).sourceUrl,
      sourceUrl,
    );
});

test("model typography normalization preserves Plus Pro and Ultra variants", () => {
  assert.equal(
    normalizeReferenceModel("  Ｇａｌａｘｙ　Ｓ２４  "),
    "galaxy s24",
  );
  assert.equal(normalizeReferenceModel("Galaxy-S24"), "galaxy s24");
  assert.equal(normalizeReferenceModel("Galaxy S24＋"), "galaxy s24 plus");
  assert.notEqual(
    normalizeReferenceModel("Galaxy S24+"),
    normalizeReferenceModel("Galaxy S24"),
  );
  assert.notEqual(
    normalizeReferenceModel("Galaxy S24 Ultra"),
    normalizeReferenceModel("Galaxy S24"),
  );
  assert.notEqual(
    normalizeReferenceModel("iPhone 15 Pro"),
    normalizeReferenceModel("iPhone 15 Pro Max"),
  );
  assert.notEqual(
    normalizeReferenceModel("iPhone 15"),
    normalizeReferenceModel("iPhone 15 Pro"),
  );
});

test("reference summaries need three distinct sources within inclusive 0 to 30 days", () => {
  const summary = summarizeReferencePrices(
    identity,
    [
      observation("today", { price: 600000 }),
      observation("edge", { observedAt: "2026-10-12", price: 400000 }),
      observation("middle", { observedAt: "2026-11-01", price: 500000 }),
      observation("stale", { observedAt: "2026-10-11", price: 100000 }),
      observation("future", { observedAt: "2026-11-12", price: 900000 }),
      observation("sample", { sample: true, price: 1 }),
    ],
    now,
  );
  assert.equal(summary.identityComplete, true);
  assert.equal(summary.eligibleCount, 3);
  assert.equal(summary.excludedCount, 3);
  assert.deepEqual(summary.groups.listing, {
    kind: "listing",
    label: "게시가격",
    status: "sufficient",
    count: 3,
    sourceCount: 3,
    min: 400000,
    lowerQuartile: 450000,
    upperQuartile: 550000,
    median: 500000,
    max: 600000,
  });
});

test("insufficient reference groups expose no price statistics", () => {
  const summary = summarizeReferencePrices(
    identity,
    [observation("a"), observation("b")],
    now,
  );
  assert.equal(summary.groups.listing.status, "insufficient");
  for (const key of ["min", "median", "max"])
    assert.equal(Object.hasOwn(summary.groups.listing, key), false);
});

test("listing buyback and sold prices remain separate evidence groups", () => {
  const mixed = [
    observation("l1"),
    observation("l2"),
    observation("b1", { kind: "buyback" }),
    observation("b2", { kind: "buyback" }),
    observation("s1", { kind: "sold" }),
    observation("s2", { kind: "sold" }),
  ];
  const summary = summarizeReferencePrices(identity, mixed, now);
  assert.equal(summary.eligibleCount, 6);
  for (const group of Object.values(summary.groups)) {
    assert.equal(group.status, "insufficient");
    assert.equal(group.sourceCount, 2);
    assert.equal(group.median, undefined);
  }
});

test("capacity grade and exact model identity are never pooled", () => {
  const summary = summarizeReferencePrices(
    identity,
    [
      observation("exact", { model: "GALAXY-S24" }),
      observation("capacity", { storageGB: 128 }),
      observation("condition", { grade: "fair" }),
      observation("plus", { model: "Galaxy S24+" }),
      observation("ultra", { model: "Galaxy S24 Ultra" }),
    ],
    now,
  );
  assert.equal(summary.eligibleCount, 1);
  assert.equal(summary.excludedCount, 4);
  assert.equal(summary.groups.listing.status, "insufficient");
  for (const incomplete of [
    { model: "Galaxy S24" },
    { ...identity, model: "" },
    { ...identity, storageGB: undefined },
    { ...identity, grade: undefined },
  ]) {
    const result = summarizeReferencePrices(
      incomplete,
      [observation("one")],
      now,
    );
    assert.equal(result.identityComplete, false);
    assert.equal(result.eligibleCount, 0);
  }
});

test("peripherals without storage compare only other records for the same category", () => {
  const keyboard = { model: "Model One", category: "keyboard" as const, grade: "good" as const };
  const item = observation("keyboard", { ...keyboard, storageGB: undefined });
  const other = observation("audio", { ...keyboard, category: "audio", storageGB: undefined });
  const summary = summarizeReferencePrices(keyboard, [item, other], now);
  assert.equal(summary.identityComplete, true);
  assert.equal(summary.eligibleCount, 1);
  assert.equal(summary.excludedCount, 1);
});

test("repeated URLs dates fragments and tracking tags cannot create three sources", () => {
  const summary = summarizeReferencePrices(
    identity,
    [
      observation("old", {
        observedAt: "2026-10-25",
        price: 700000,
        sourceUrl: "https://MARKET.example.com:443/item?b=2&a=1#detail",
      }),
      observation("latest", {
        price: 500000,
        sourceUrl: "https://market.example.com/item?a=1&b=2&utm_source=test",
      }),
      observation("duplicate", {
        price: 500000,
        sourceUrl: "https://market.example.com/item?utm_campaign=test&b=2&a=1",
      }),
    ],
    now,
  );
  assert.equal(summary.eligibleCount, 3);
  assert.equal(summary.deduplicatedCount, 2);
  assert.equal(summary.groups.listing.sourceCount, 1);
  assert.equal(summary.groups.listing.status, "insufficient");
});

test("each source contributes only its latest price and even median is arithmetic", () => {
  const input = [
    observation("a-old", {
      price: 900000,
      observedAt: "2026-10-25",
      sourceUrl: "https://market.example.com/a",
    }),
    observation("a-new", {
      price: 100001,
      sourceUrl: "https://market.example.com/a",
    }),
    observation("b", { price: 200001 }),
    observation("c", { price: 300000 }),
    observation("d", { price: 400000 }),
  ];
  const summary = summarizeReferencePrices(identity, input, now);
  assert.equal(summary.groups.listing.count, 4);
  assert.equal(summary.groups.listing.min, 100001);
  assert.equal(summary.groups.listing.median, 250000.5);
  assert.equal(summary.groups.listing.max, 400000);
  assert.deepEqual(
    summarizeReferencePrices(identity, input.slice().reverse(), now),
    summary,
  );
});

test("strict price arrays reject holes and conflicting duplicate IDs without input mutation", () => {
  assert.throws(() => parseReferencePrices({ items: [] }));
  assert.throws(() => parseReferencePrices(new Array(1)));
  assert.throws(() => parseReferencePrices(new Array(10001)));
  assert.throws(() =>
    parseReferencePrices([observation("a"), observation("a", { price: 1 })]),
  );
  const repeated = observation("a");
  const input = [repeated, repeated];
  const before = JSON.stringify(input);
  const deduplicated = parseReferencePrices(input);
  assert.equal(deduplicated.length, 1);
  assert.equal(deduplicated[0].id, repeated.id);
  assert.equal(JSON.stringify(input), before);
  const result = summarizeReferencePrices(identity, input, now);
  assert.equal(result.groups.listing.sourceCount, 1);
  assert.equal(JSON.stringify(input), before);
  assert.throws(() => summarizeReferencePrices(identity, [], "2026-02-30"));
});
