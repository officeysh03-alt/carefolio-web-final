import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addYears,
  daysUntil,
  inferWarranty,
  parseReceipt,
  reminderEvents,
  compareCosts,
  validateBackup,
  defaultSettings,
  isDate,
  warrantyStatus,
  makeDemo,
  mergeBackup,
  calendarContent,
  normalizeLeadDays,
  normalizeCountry,
  today,
  WARRANTY_POLICY_CHECKED_AT,
  migrateLegacyEstimates,
  isRecognizedPhoneModel,
  parseWonInput,
  validateDevice,
  warrantiesAfterEdit,
  displayPurchaseDate,
  displayPurchasePrice,
} from "../src/domain.ts";

test("invalid explicit purchase date never falls back to manufacturing, delivery or warranty dates", () => {
  for (const purchase of [
    "구매일: 2026.02.31",
    "구매일: 확인 불가",
    "Purchase Date: unreadable",
  ]) {
    const parsed = parseReceipt(
      `상품명: 단일 기기\n${purchase}\n제조일: 2026.01.01\n배송일: 2026.03.01\n보증 만료일: 2028.01.01\n결제 금액: 500,000원`,
    );
    assert.equal(parsed.purchaseDate, undefined);
    assert.equal(parsed.price, 500000);
    assert.equal(parsed.name, "단일 기기");
    assert.equal(parsed.multipleItems, undefined);
    assert.match(
      parsed.warnings?.join(" ") ?? "",
      /구매일.*다른 날짜로 대체하지/,
    );
  }
  assert.equal(
    parseReceipt("제조일: 2026.01.01\n보증 만료일: 2028.01.01").purchaseDate,
    undefined,
  );
});

test("joined OCR date rows cannot turn a manufacture date into an invalid or missing purchase date", () => {
  for (const source of [
    "구매일: 2026.02.31 제조일: 2026.01.01",
    "구매일: 미확인 제조일: 2026.01.01",
    "Purchase Date: unreadable Delivery Date: 2026.01.01",
    "구매일\n제조일: 2026.01.01",
    "구매일: 2026.02.31 2026.01.01",
  ]) {
    const parsed = parseReceipt(source);
    assert.equal(parsed.purchaseDate, undefined, source);
    assert.match(parsed.warnings?.join(" ") ?? "", /다른 날짜로 대체하지/);
  }
  assert.equal(
    parseReceipt("구매일: 2026.01.02 제조일: 2025.01.01").purchaseDate,
    "2026-01-02",
  );
  assert.equal(parseReceipt("구매일\n2026.01.02").purchaseDate, "2026-01-02");
});

test("different purchase dates require review regardless of order or OCR line breaks", () => {
  for (const dates of [
    "구매일: 2025-09-09\n구매일: 2025-10-19",
    "구매일: 2025-10-19\n구매일: 2025-09-09",
    "Purchase Date: 2025/09/09 Payment Date: 2025/10/19",
    "구매일:\n2025-09-09\n결제일:\n2025-10-19",
    "2025-09-09\n2025-10-19",
  ]) {
    const parsed = parseReceipt("상품명: 테스트 기기\n" + dates + "\n결제 금액: 150,000원");
    assert.equal(parsed.purchaseDate, undefined, dates);
    assert.match(parsed.warnings?.join(" ") ?? "", /서로 다른 구매일/, dates);
    assert.equal(parsed.price, 150000);
    assert.equal(parsed.name, "테스트 기기");
  }
  const repeated = parseReceipt("구매일: 2025-09-09\n결제일: 2025.9.9");
  assert.equal(repeated.purchaseDate, "2025-09-09");
  assert.equal(repeated.warnings, undefined);
});

test("coupon and membership dates never become purchase dates, including split OCR labels", () => {
  for (const source of [
    "쿠폰 사용기한: 2025-10-31",
    "쿠폰 사용기한\n2025-10-31",
    "Coupon valid until:\n2025-10-31",
    "멤버십 갱신일: 2025-10-31",
    "구매일: 미확인 쿠폰 사용기한: 2025-10-31",
  ]) {
    assert.equal(parseReceipt(source).purchaseDate, undefined, source);
  }
  assert.equal(
    parseReceipt("쿠폰 사용기한: 2025-10-31\n거래일시: 2025-09-12 13:30").purchaseDate,
    "2025-09-12",
  );
});

test("valid labelled date formats, adjacent OCR values and an unlabelled receipt date remain supported", () => {
  for (const source of [
    "구 매 일: 2026.1.2",
    "주문일자: 2026년 1월 2일",
    "Payment Date 2026/01/02",
    "Purchase Date: 2026-01-02",
    "구매일:\n2026.01.02",
    "2026.01.02 12:30",
  ]) {
    assert.equal(parseReceipt(source).purchaseDate, "2026-01-02", source);
  }
  assert.equal(
    parseReceipt("제조일: 2025.01.01\n구매일: 2026.01.02").purchaseDate,
    "2026-01-02",
  );
});

test("a separate foreign currency header blocks won candidates even when digits or a won suffix are readable", () => {
  for (const header of [
    "Currency: USD",
    "Currency Code: EUR",
    "통화: JPY",
    "결제 통화: USD",
    "Currency USD",
  ]) {
    for (const total of ["Amount Paid: 900", "결제 금액: 900,000원"]) {
      const parsed = parseReceipt(`상품명: 단일 기기\n${header}\n${total}`);
      assert.equal(parsed.price, undefined, header);
      assert.equal(parsed.name, "단일 기기");
      assert.equal(parsed.multipleItems, undefined);
      assert.match(parsed.warnings?.join(" ") ?? "", /통화.*원화/);
    }
  }
  for (const header of [
    "Currency: KRW",
    "통화: 원",
    "Currency: KRW (Won)",
    "통화 단위: 한국 원",
  ]) {
    assert.equal(
      parseReceipt(`${header}\nAmount Paid: 900,000 KRW`).price,
      900000,
      header,
    );
  }
  assert.equal(
    parseReceipt("Currency: USD\nCurrency: KRW\n결제 금액: 900,000원").price,
    undefined,
  );
});

test("recognizable model manufacturer mismatch cannot inherit another manufacturer's warranty", () => {
  for (const [brand, category, model] of [
    ["Apple", "tablet", "Galaxy Tab S10"],
    ["Samsung", "tablet", "iPad Air"],
    ["Apple", "laptop", "LG gram 17"],
    ["Samsung", "audio", "AirPods Pro"],
    ["LG", "laptop", "MacBook Air"],
    ["Apple", "tablet", "SM-X820"],
  ] as const) {
    const warranty = inferWarranty({
      brand,
      category,
      model,
      country: "대한민국",
      condition: "new",
      purchaseDate: "2026-01-01",
    });
    assert.equal(warranty.length, 1);
    assert.equal(warranty[0].state, "needs-check");
    assert.equal(warranty[0].expiry, undefined);
    assert.match(warranty[0].note, /모델명과 선택한 제조사/);
  }
  assert.equal(
    inferWarranty({
      brand: "Samsung",
      category: "tablet",
      model: "Galaxy Tab S10",
      country: "대한민국",
      condition: "new",
      purchaseDate: "2026-01-01",
    })[0].state,
    "estimated",
  );
});

test("actual payment labels outrank subtotals regardless of row order", () => {
  for (const label of [
    "총 결제",
    "최종 결제금액",
    "실 결제금액",
    "결제 금액",
    "Amount Paid",
  ]) {
    for (const lines of [
      [`${label}: 900,000원`, "합계: 1,000,000원", "할인: 100,000원"],
      ["합계: 1,000,000원", "할인: 100,000원", `${label}: 900,000원`],
    ]) {
      const parsed = parseReceipt(`상품명: 테스트 기기\n${lines.join("\n")}`);
      assert.equal(parsed.price, 900000, label);
      assert.equal(parsed.name, "테스트 기기");
      assert.equal(parsed.multipleItems, undefined);
    }
  }
  assert.equal(parseReceipt("결\t제\t금\t액:\t900000원").price, 900000);
});

test("English SUBTOTAL and VAT cannot become the total", () => {
  assert.deepEqual(
    parseReceipt("SUBTOTAL: 1,000,000 KRW\nVAT: 100,000 KRW"),
    {},
  );
  assert.equal(
    parseReceipt(
      "SUBTOTAL: 1,000,000 KRW\nVAT: 100,000 KRW\nTOTAL: 1,100,000 KRW",
    ).price,
    1100000,
  );
  assert.equal(
    parseReceipt(
      "TOTAL: 1,100,000 KRW\nAmount Paid: 1,000,000 KRW\nDiscount: 100,000 KRW",
    ).price,
    1000000,
  );
  assert.equal(
    parseReceipt("TOTAL VAT: 100,000 KRW\nTOTAL: 1,100,000 KRW").price,
    1100000,
  );
});

test("weak totals with discounts or coupons remain unknown with a monetary warning", () => {
  for (const adjustment of [
    "할인: 100,000원",
    "쿠폰 사용: 100,000원",
    "Discount: 100,000 KRW",
    "Coupon: 100,000 KRW",
  ]) {
    const parsed = parseReceipt(
      `상품명: 테스트 기기\n합계: 1,000,000원\n${adjustment}`,
    );
    assert.equal(parsed.price, undefined);
    assert.equal(parsed.name, "테스트 기기");
    assert.ok(parsed.warnings?.length);
    assert.equal(parsed.multipleItems, undefined);
  }
});

test("different actual payment amounts warn without pretending the receipt has multiple products", () => {
  const parsed = parseReceipt(
    "상품명: 단일 기기\n구매일: 2026.10.01\n결제 금액: 900,000원\n실 결제금액: 800,000원\n합계: 1,000,000원",
  );
  assert.equal(parsed.price, undefined);
  assert.equal(parsed.name, "단일 기기");
  assert.equal(parsed.purchaseDate, "2026-10-01");
  assert.equal(parsed.multipleItems, undefined);
  assert.match(parsed.warnings?.join(" ") ?? "", /서로 다른 결제금액/);
  const repeated = parseReceipt(
    "결제 금액: 900,000원\nAmount Paid: 900,000 KRW",
  );
  assert.equal(repeated.price, 900000);
  assert.equal(repeated.warnings, undefined);
});

test("an unreadable actual payment never falls back to a readable weak total", () => {
  for (const amount of [
    "1,2원",
    "9O0,000원",
    "1.5원",
    "$900",
    "900 USD",
    "9 0원",
    "미확인",
  ]) {
    const parsed = parseReceipt(
      `상품명: 단일 기기\n합계: 1,000,000원\n최종 결제금액: ${amount}`,
    );
    assert.equal(parsed.price, undefined, amount);
    assert.equal(parsed.name, "단일 기기");
    assert.equal(parsed.multipleItems, undefined);
    assert.ok(parsed.warnings?.length, amount);
  }
  assert.equal(parseReceipt("TOTAL: $900").price, undefined);
  assert.equal(
    parseReceipt("합계: 1,000원\nTOTAL: 2,000 KRW").price,
    undefined,
  );
});

test("only product multiplicity sets the multipleItems marker and no paid total bypasses it", () => {
  const parsed = parseReceipt(
    "상품명: 기기\n상품명: 액세서리\n결제 금액: 900,000원",
  );
  assert.equal(parsed.multipleItems, true);
  assert.equal(parsed.price, undefined);
  assert.equal(parsed.name, undefined);
});

const base = {
  brand: "Samsung" as const,
  category: "tablet" as const,
  country: "대한민국",
  condition: "new" as const,
  purchaseDate: "2026-01-01",
  model: "Galaxy Tab S10",
};
test("Galaxy Tab purchase policy boundary and separate battery coverage", () => {
  const before = inferWarranty({ ...base, purchaseDate: "2025-12-31" });
  const after = inferWarranty(base);
  assert.equal(before[0].expiry, "2026-12-31");
  assert.equal(after[0].expiry, "2028-01-01");
  assert.equal(after[1].expiry, "2027-01-01");
});
test("overseas and secondhand coverage stays unconfirmed", () => {
  assert.equal(
    inferWarranty({ ...base, country: "미국" })[0].state,
    "needs-check",
  );
  assert.equal(
    inferWarranty({ ...base, condition: "used" })[0].expiry,
    undefined,
  );
});
test("unknown Samsung models are not assigned smartphone rules", () => {
  assert.equal(
    inferWarranty({ ...base, category: "phone", model: "Unknown" })[0].state,
    "needs-check",
  );
});

test("wearables and accessories cannot inherit smartphone or tablet warranty estimates", () => {
  for (const model of [
    "Galaxy Watch7",
    "갤럭시 워치7",
    "Galaxy Fit3",
    "Galaxy Ring",
    "Galaxy SmartTag2",
  ]) {
    assert.equal(isRecognizedPhoneModel("Samsung", model), false);
    for (const category of ["phone", "tablet", "laptop", "audio"] as const)
      assert.equal(
        inferWarranty({ ...base, category, model })[0].state,
        "needs-check",
      );
  }
  assert.equal(isRecognizedPhoneModel("Samsung", "Galaxy S24 Ultra"), true);
  assert.equal(isRecognizedPhoneModel("Samsung", "갤럭시 Z 플립6"), true);
  assert.equal(isRecognizedPhoneModel("Samsung", "SM-S921N"), true);
});

test("a recognized model family cannot receive another category's warranty policy", () => {
  for (const [brand, model, category] of [
    ["Apple", "iPhone 15 Pro", "laptop"],
    ["Samsung", "Galaxy Tab S10", "audio"],
    ["Samsung", "Galaxy Book4", "audio"],
    ["Apple", "AirPods Pro", "tablet"],
  ] as const) {
    const warranty = inferWarranty({ ...base, brand, model, category })[0];
    assert.equal(warranty.state, "needs-check");
    assert.equal(warranty.expiry, undefined);
  }
});

test("backup IDs cannot be empty and comparison identities must be unique", () => {
  const original = makeDemo()[0];
  const backup = { version: 1, devices: [original], settings: defaultSettings };
  for (const id of ["", "   "]) {
    assert.throws(() =>
      validateBackup({ ...backup, devices: [{ ...original, id }] }),
    );
    assert.throws(() =>
      validateBackup({
        ...backup,
        devices: [
          {
            ...original,
            repairs: [{ id, date: today(), part: "화면", cost: 1, note: "" }],
          },
        ],
      }),
    );
  }
  const comparison = {
    id: "c",
    date: today(),
    repair: 1,
    replacement: 2,
    resale: 0,
    replacementType: "new",
    reason: "견적",
    source: "공식",
  };
  assert.throws(() =>
    validateBackup({
      ...backup,
      devices: [
        {
          ...original,
          comparisons: [comparison, { ...comparison, repair: 2 }],
        },
      ],
    }),
  );
});
test("LG delivery date is the warranty start", () => {
  assert.equal(
    inferWarranty({
      ...base,
      brand: "LG",
      category: "laptop",
      model: "LG Gram 16",
      deliveryDate: "2026-01-05",
    })[0].expiry,
    "2027-01-05",
  );
});

test("LG appliances require model-specific confirmation and policy dates reflect actual review", () => {
  const appliance = inferWarranty({
    ...base,
    brand: "LG",
    category: "appliance",
    model: "에어컨",
    deliveryDate: "2026-01-05",
  });
  assert.equal(appliance[0].state, "needs-check");
  assert.equal(appliance[0].expiry, undefined);
  assert.match(appliance[0].note, /제품 종류/);
  assert.equal(appliance[0].checkedAt, WARRANTY_POLICY_CHECKED_AT);
  const phone = inferWarranty({
    ...base,
    brand: "Apple",
    category: "phone",
    model: "iPhone 15 Pro",
  });
  assert.equal(
    phone[0].source,
    "https://support.apple.com/ko-kr/iphone/repair",
  );
  assert.match(phone[0].note, /개인·일반/);
});

test("legacy LG automatic appliance estimates retire without altering confirmed or manual evidence", () => {
  const device = {
    ...makeDemo()[0],
    brand: "LG" as const,
    category: "appliance" as const,
  };
  const old = {
    item: "본체",
    start: "2026-01-01",
    expiry: "2027-01-01",
    state: "estimated" as const,
    source: "https://www.lge.co.kr/support/rates-warranty-guide",
    checkedAt: "2026-10-12",
    note: "일반적인 제조 결함 기준의 예상 날짜입니다. 모델·사용 용도·고장 원인에 따라 달라질 수 있어요.",
  };
  const data = {
    version: 1 as const,
    devices: [{ ...device, warranty: [old] }],
    settings: defaultSettings,
    seeded: true,
  };
  const migrated = migrateLegacyEstimates(data);
  assert.equal(migrated.devices[0].warranty[0].state, "needs-check");
  assert.equal(migrated.devices[0].warranty[0].expiry, undefined);
  assert.match(migrated.devices[0].warranty[0].note, /2027-01-01/);
  assert.equal(data.devices[0].warranty[0].expiry, "2027-01-01");
  assert.deepEqual(migrateLegacyEstimates(migrated), migrated);
  for (const w of [
    { ...old, state: "confirmed" as const },
    { ...old, note: "사용자가 직접 입력한 예상 날짜입니다." },
    { ...old, note: `${old.note} 사용자 추가 메모` },
  ]) {
    const original = { ...data, devices: [{ ...device, warranty: [w] }] };
    assert.deepEqual(migrateLegacyEstimates(original), original);
  }
});
test("leap dates clamp and day calculations cross year boundaries", () => {
  assert.equal(addYears("2024-02-29", 1), "2025-02-28");
  assert.equal(daysUntil("2027-01-01", "2026-12-31"), 1);
  assert.equal(daysUntil("2026-10-12", "2026-10-12"), 0);
  assert.equal(isDate("2026-02-31"), false);
});
test("receipt total does not accidentally take VAT or card number", () => {
  const r = parseReceipt(
    "판매처: 삼성닷컴\n상품명: Galaxy Book4\n구매일: 2026.9.2\n부가세: 100,000원\n카드번호: 1234\n결제 금액: 1,100,000원",
  );
  assert.deepEqual(r, {
    purchaseDate: "2026-09-02",
    price: 1100000,
    store: "삼성닷컴",
    name: "Galaxy Book4",
  });
});
test("malformed receipt dates and absent totals remain missing", () => {
  assert.deepEqual(parseReceipt("2026.02.31\n카드번호: 1234"), {});
});
test("ambiguous OCR amounts stay empty without losing other receipt fields", () => {
  const result = parseReceipt(
    "구매처: 삼성닷컴\n상품명: Galaxy Book\n결제 금액: 15250,000원",
  );
  assert.equal(result.price, undefined);
  assert.equal(result.name, "Galaxy Book");
  assert.equal(parseReceipt("결제 금액: 1.234원").price, undefined);
});
test("multiple receipt products never assign the basket total to the first device", () => {
  const result = parseReceipt(
    "구매처: 삼성닷컴\n상품명: Galaxy S24\n상품명: Galaxy Buds3\n구매일: 2026.10.01\n합계: 1,200,000원",
  );
  assert.equal(result.purchaseDate, "2026-10-01");
  assert.equal(result.store, "삼성닷컴");
  assert.equal(result.price, undefined);
  assert.equal(result.name, undefined);
  assert.ok(result.warnings?.length);
});
test("receipt quantity indicators suppress ambiguous product totals", () => {
  for (const quantity of [
    "수량: 2",
    "수 량: 3개",
    "총 2개",
    "Qty: 2",
    "Quantity: 2",
    "상품 수: 2",
  ])
    assert.equal(
      parseReceipt(`상품명: Galaxy S24\n${quantity}\n합계: 1,200,000원`).price,
      undefined,
      quantity,
    );
  assert.equal(
    parseReceipt("상품명: Galaxy S24 (2개)\n합계: 1,200,000원").price,
    undefined,
  );
});
test("one product and its model line remain a single receipt item", () => {
  const result = parseReceipt(
    "상품명: iPhone 16 256GB\n모델명: A3287\n수량: 1\n합계: 1,200,000원",
  );
  assert.equal(result.price, 1200000);
  assert.equal(result.name, "iPhone 16 256GB");
  assert.equal(result.warnings, undefined);
});
test("replacement net cost deducts the full resale price", () => {
  assert.deepEqual(compareCosts(200000, 1000000, 300000), {
    net: 700000,
    saving: 500000,
    choice: "repair",
    ratio: 29,
  });
  const freeRepair = compareCosts(0, 100000, 120000);
  assert.equal(freeRepair.net, -20000);
  assert.equal(freeRepair.choice, "replace");
  assert.equal(freeRepair.saving, 20000);
  assert.equal(compareCosts(10000, 100000, 120000).saving, 30000);
  assert.equal(compareCosts(0, 100000, 100000).saving, 0);
});

test("won inputs reject ambiguous formatting without converting it into a free amount", () => {
  for (const input of [
    "",
    " ",
    ",",
    "1,2",
    "12,34",
    "1e3",
    "0x10",
    "1.5",
    "-1",
    "Infinity",
    "10000000001",
  ]) {
    assert.equal(parseWonInput(input), undefined);
  }
  assert.equal(parseWonInput("", true), 0);
  assert.equal(parseWonInput("0"), 0);
  assert.equal(parseWonInput(" 1,234,000 "), 1234000);
  assert.equal(parseWonInput("10000000000"), 1e10);
});
test("notification events omit past dates and include distinct warranty items", () => {
  const d: any = {
    id: "x",
    name: "Tab",
    warranty: inferWarranty(base),
    repairs: [],
  };
  const events = reminderEvents([d, { ...d, id: "sample", demo: true }], [30, 7], "2026-12-15");
  assert.equal(events.length, 3);
  assert.ok(events.every((e) => e.deviceId === d.id));
  assert.ok(events.every((e) => e.date > "2026-12-15"));
});
test("calendar treats imported IDs and bare carriage returns as text rather than calendar properties", () => {
  const device = {
    ...makeDemo()[0],
    id: "backup-id\r\nBEGIN:VEVENT\rATTENDEE:injected",
    demo: false,
    name: "내 기기\rBEGIN:VALARM\nSUMMARY:injected;one,two\\end",
    warranty: [
      {
        item: "본체\rATTENDEE:unexpected",
        start: "2026-01-01",
        expiry: "2026-12-01",
        state: "confirmed" as const,
        source: "",
        checkedAt: "2026-11-01",
        note: "검사 자료",
      },
    ],
    repairs: [],
  };
  const result = calendarContent(
    [device],
    [1],
    "2026-11-01",
    new Date("2026-11-01T00:00:00Z"),
  );
  const unfolded = result.content.replace(/\r\n[ \t]/g, "");
  assert.equal(result.count, 1);
  assert.equal((unfolded.match(/^BEGIN:VEVENT$/gm) ?? []).length, 1);
  assert.equal((unfolded.match(/^END:VEVENT$/gm) ?? []).length, 1);
  assert.equal(
    /^ATTENDEE:|^BEGIN:VALARM|^SUMMARY:injected/m.test(unfolded),
    false,
  );
  assert.equal(unfolded.replaceAll("\r\n", "").includes("\r"), false);
  assert.equal(unfolded.replaceAll("\r\n", "").includes("\n"), false);
  assert.ok(
    unfolded.includes("UID:backup-id\\nBEGIN:VEVENT\\nATTENDEE:injected"),
  );
  assert.ok(unfolded.includes("\\;one\\,two\\\\end"));
  assert.equal(
    calendarContent(
      [device],
      [1],
      "2026-11-01",
      new Date("2026-11-01T00:00:00Z"),
    ).content,
    result.content,
  );
});

test("calendar includes repair coverage, today, stable UIDs and UTF-8 folding", () => {
  const d = makeDemo("2026-10-12")[0];
  d.demo = false;
  d.warranty = [];
  d.repairs = [
    {
      id: "r1",
      date: "2026-10-01",
      part: "아주 긴 부품 이름".repeat(15),
      cost: 10000,
      note: "",
      warrantyExpiry: "2026-10-19",
    },
  ];
  const events = reminderEvents([d], [7], "2026-10-12");
  assert.equal(events.length, 1);
  assert.equal(events[0].date, "2026-10-12");
  const calendar = calendarContent(
    [d],
    [7],
    "2026-10-12",
    new Date("2026-10-12T00:00:00Z"),
  );
  assert.equal(calendar.count, 1);
  assert.ok(calendar.content.includes("DTEND;VALUE=DATE:20261013"));
  assert.ok(calendar.content.includes(`UID:${events[0].id}@carefolio`));
  assert.ok(
    calendar.content
      .split("\r\n")
      .every((line) => new TextEncoder().encode(line).length <= 75),
  );
  const a = reminderEvents([d], [7, 1], "2026-10-12")
    .map((x) => x.id)
    .sort();
  const b = reminderEvents([d], [1, 7], "2026-10-12")
    .map((x) => x.id)
    .sort();
  assert.deepEqual(a, b);
});
test("backup merge preserves current records and handles conflicting IDs without loss", () => {
  const original = makeDemo()[0];
  const current = {
    version: 1 as const,
    devices: [original],
    settings: defaultSettings,
    seeded: true,
  };
  const incoming = {
    ...current,
    devices: [original, { ...original, id: "second" }],
  };
  const result = mergeBackup(current, incoming);
  assert.equal(result.added, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.data.devices.length, 2);
  const conflict = mergeBackup(current, {
    ...current,
    devices: [{ ...original, name: "다른 기기" }],
  });
  assert.equal(conflict.conflicts, 1);
  assert.equal(conflict.data.devices[0].name, original.name);
  assert.notEqual(conflict.data.devices[1].id, original.id);
});
test("pristine samples merge across install dates, legacy backups and repeated imports", () => {
  const legacyDay = "2026-09-19";
  const stamp = new Date(`${legacyDay}T12:00:00`).getTime().toString(36);
  const oldSamples = makeDemo(legacyDay).map((sample, i) => ({
    ...sample, id: `demo-${stamp}-old${i}`,
  }));
  const current = {
    version: 1 as const, devices: makeDemo("2026-11-23"), settings: defaultSettings, seeded: true,
  };
  const older = { ...current, devices: oldSamples };
  for (const [target, backup] of [[current, older], [older, current]]) {
    const result = mergeBackup(target, backup);
    assert.deepEqual(result.data.devices, target.devices);
    assert.equal(result.added, 0);
    assert.equal(result.skipped, 4);
    assert.equal(mergeBackup(result.data, backup).skipped, 4);
  }
  const withCopies = { ...current, devices: [...current.devices, ...oldSamples] };
  const restored = mergeBackup({ ...current, devices: [] }, withCopies);
  assert.deepEqual(restored.data.devices, current.devices);
  assert.equal(restored.added, 4);
  assert.equal(restored.skipped, 4);
});

test("sample recognition keeps modified sample content and distinct personal devices of the same model", () => {
  const target = makeDemo("2026-11-22");
  const source = makeDemo("2026-11-23");
  const personal = { ...source[0], demo: false };
  const edited = [
    { ...source[0], serial: "사용자가 입력한 일련번호" },
    { ...source[1], warranty: source[1].warranty.map((w) => ({ ...w, note: "센터 확인" })) },
    { ...source[2], receipt: { ...source[2].receipt!, text: "내 구매 증빙" } },
    { ...source[3], repairs: [{ id: "repair", date: "2026-11-23", cost: 500, part: "부품", note: "" }] },
  ];
  const current = {
    version: 1 as const, devices: [...target, { ...personal, id: "owned-A" }], settings: defaultSettings, seeded: true,
  };
  const incoming = { ...current, devices: [...edited, { ...personal, id: "owned-B" }] };
  const merged = mergeBackup(current, incoming);
  assert.deepEqual(merged.data.devices, [...current.devices, ...incoming.devices]);
  assert.equal(mergeBackup(merged.data, incoming).added, 0);
  const reverse = mergeBackup(incoming, current);
  assert.deepEqual(reverse.data.devices, [...incoming.devices, ...current.devices]);
});

test("repeated conflicting backup imports preserve one copy per original ID and content", () => {
  const original = makeDemo()[0];
  const current = {
    version: 1 as const,
    devices: [original],
    settings: defaultSettings,
    seeded: true,
  };
  const incoming = {
    ...current,
    devices: [{ ...original, name: "백업에서 수정한 기기" }],
  };
  const first = mergeBackup(current, incoming);
  const second = mergeBackup(first.data, incoming);
  assert.equal(first.conflicts, 1);
  assert.equal(first.added, 1);
  assert.equal(second.added, 0);
  assert.equal(second.skipped, 1);
  assert.deepEqual(second.data.devices, first.data.devices);
  assert.equal(current.devices.length, 1);
  // Object property ordering is not a change in the backed-up device.
  const reordered = { ...incoming.devices[0] };
  delete (reordered as Partial<typeof reordered>).name;
  reordered.name = incoming.devices[0].name;
  assert.equal(
    mergeBackup(first.data, { ...current, devices: [reordered] }).added,
    0,
  );
});

test("a conflicting generated restore ID cannot overwrite or hide either version", () => {
  const device = makeDemo()[0];
  const current = {
    version: 1 as const,
    devices: [device],
    settings: defaultSettings,
    seeded: true,
  };
  const incoming = {
    ...current,
    devices: [{ ...device, name: "백업 속 다른 이름" }],
  };
  const first = mergeBackup(current, incoming);
  const occupied = {
    ...first.data,
    devices: first.data.devices.map((d) =>
      d.id === device.id ? d : { ...d, name: "이미 차지한 다른 내용" },
    ),
  };
  const restored = mergeBackup(occupied, incoming);
  assert.equal(restored.added, 1);
  assert.equal(restored.data.devices.length, 3);
  assert.ok(
    restored.data.devices.some((d) => d.name === "이미 차지한 다른 내용"),
  );
  assert.ok(restored.data.devices.some((d) => d.name === "백업 속 다른 이름"));
  assert.equal(mergeBackup(restored.data, incoming).added, 0);
});
test("backup merging keeps distinct source IDs and distinct versions of a conflict", () => {
  const original = makeDemo()[0];
  const current = {
    version: 1 as const,
    devices: [original],
    settings: defaultSettings,
    seeded: true,
  };
  const first = mergeBackup(current, {
    ...current,
    devices: [
      { ...original, name: "수정본" },
      { ...original, id: "another-device" },
    ],
  });
  assert.equal(first.added, 2);
  const next = mergeBackup(first.data, {
    ...current,
    devices: [{ ...original, name: "또 다른 수정본" }],
  });
  assert.equal(next.added, 1);
  assert.equal(next.data.devices.length, 4);
  assert.equal(new Set(next.data.devices.map((d) => d.id)).size, 4);
});
test("backup comparison records round-trip and invalid values fail safely", () => {
  const d = makeDemo()[0];
  d.comparisons = [
    {
      id: "cost-1",
      date: "2026-10-12",
      repair: 30000,
      replacement: 80000,
      resale: 10000,
      replacementType: "new",
      reason: "배터리",
      source: "센터 견적",
    },
  ];
  const backup = {
    version: 1,
    devices: [d],
    settings: defaultSettings,
    seeded: true,
  };
  assert.equal(
    validateBackup(backup).devices[0].comparisons?.[0].repair,
    30000,
  );
  const surplus = { ...d.comparisons[0], resale: 100000 };
  const restored = validateBackup({
    ...backup,
    devices: [{ ...d, comparisons: [surplus] }],
  }).devices[0].comparisons?.[0];
  assert.deepEqual(restored, surplus);
  assert.ok(restored);
  assert.equal(
    compareCosts(restored.repair, restored.replacement, restored.resale).saving,
    50000,
  );
  assert.throws(() =>
    validateBackup({
      ...backup,
      devices: [{ ...d, comparisons: [{ ...d.comparisons![0], repair: -1 }] }],
    }),
  );
});
test("receipt parsing prioritizes purchase dates and handles spaced Korean OCR labels", () => {
  assert.deepEqual(
    parseReceipt(
      "배송일: 2026.10.10\n구 매 일: 2026.10.01\n상 품 명: Galaxy Tab\n구 매 처: 삼성닷컴\n결 제 금 액: 990,000원",
    ),
    {
      purchaseDate: "2026-10-01",
      price: 990000,
      name: "Galaxy Tab",
      store: "삼성닷컴",
    },
  );
  assert.equal(parseReceipt("TOTAL: $500").price, undefined);
});
test("reminder settings normalize safely and sample IDs never conflict with edited devices", () => {
  assert.deepEqual(normalizeLeadDays([]), [30, 7]);
  assert.deepEqual(normalizeLeadDays([7, 7, 30, 999]), [30, 7]);
  assert.equal(normalizeCountry(" KR "), "대한민국");
  const ids = [...makeDemo(), ...makeDemo()].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
});
test("backup import refuses bad schema and executable source URLs", () => {
  assert.throws(() => validateBackup({ version: 2, devices: [] }));
  assert.throws(() =>
    validateBackup({
      version: 1,
      devices: [{ id: "a" }],
      settings: defaultSettings,
    }),
  );
  assert.equal(
    validateBackup({
      version: 1,
      devices: [],
      settings: defaultSettings,
      seeded: false,
    }).settings.reminders,
    false,
  );
});
test("expiration today remains in the valid period", () => {
  const d: any = {
    warranty: [{ item: "본체", state: "confirmed", expiry: "2026-10-12" }],
  };
  assert.equal(warrantyStatus(d, "2026-10-12").key, "soon");
  assert.equal(warrantyStatus(d, "2026-10-13").key, "expired");
});
test("a device needs a display name but can round-trip without a model until one is added", () => {
  const original = makeDemo("2025-10-01").find(
    (device) => device.category === "audio",
  )!;
  const device = { ...original, name: "작업용 헤드셋", model: "", demo: false };
  device.warranty = inferWarranty(device);
  assert.equal(validateDevice(device), undefined);
  assert.equal(
    validateDevice({ ...device, name: " " }),
    "내 기기 이름을 입력해 주세요.",
  );
  assert.equal(device.warranty[0].state, "needs-check");
  assert.equal(device.warranty[0].expiry, undefined);
  const restored = validateBackup({
    version: 1,
    settings: defaultSettings,
    devices: [device],
  }).devices[0];
  assert.deepEqual(restored, device);
  assert.equal(warrantiesAfterEdit(restored, original)[0].state, "estimated");
});

test("paper evidence keeps its own reviewed fields across a backup and leaves the device untouched", () => {
  const device = makeDemo("2025-10-01")[0];
  const receipt = {
    name: "영수증.png",
    uri: "data:image/png;base64,AAE=",
    mime: "image/png",
    createdAt: "2025-09-03",
  };
  const restore = (attached: unknown) =>
    validateBackup(
      JSON.parse(
        JSON.stringify({
          version: 1,
          devices: [{ ...device, receipt: attached }],
          settings: defaultSettings,
        }),
      ),
    ).devices[0];
  const paperDetails = {
    productName: "매장 표기 제품",
    purchaseDate: "2025-08-31",
    warrantyMonths: 6,
  };
  for (const attached of [
    { ...receipt, paperDetails },
    {
      ...receipt,
      mime: "image/heic",
      uri: "data:image/heic;base64,AAE=",
      paperDetails,
    },
    { ...receipt, text: "기존 원문" },
    receipt,
  ]) {
    assert.deepEqual(restore(attached), { ...device, receipt: attached });
  }

  for (const invalid of [
    null,
    [],
    false,
    "미확인",
    { productName: "   " },
    { productName: 15 },
    { purchaseDate: "2025-02-30" },
    { purchaseDate: 20250131 },
    { warrantyMonths: 1.5 },
    { warrantyMonths: 1201 },
    { price: 10000 },
    { ...paperDetails, rawText: "카드번호" },
  ]) {
    assert.throws(
      () => restore({ ...receipt, paperDetails: invalid }),
      /첨부 파일/,
    );
  }
  for (const overrides of [
    { kind: "order" },
    { kind: "label" },
    { kind: "manual" },
    { uri: undefined },
    { uri: "data:image/png;base64,AB==" },
    { mime: "image/jpeg" },
    { uri: "data:application/pdf;base64,QQ==", mime: "application/pdf" },
  ]) {
    assert.throws(
      () => restore({ ...receipt, ...overrides, paperDetails }),
      /첨부 파일/,
    );
  }
});

test("unknown purchase values are explicit and round-trip without becoming a date or free purchase", () => {
  const original = makeDemo()[0];
  const unknown = {
    ...original,
    purchaseDate: "",
    purchaseDateUnknown: true,
    price: 0,
    purchasePriceUnknown: true,
    warranty: inferWarranty({
      ...original,
      purchaseDate: "",
      purchaseDateUnknown: true,
    }),
  };
  assert.equal(validateDevice(unknown), undefined);
  assert.equal(displayPurchaseDate(unknown), "알 수 없음");
  assert.equal(displayPurchasePrice(unknown), "알 수 없음");
  assert.equal(displayPurchasePrice({ price: 0 }), "0원");
  const restored = validateBackup({
    version: 1,
    devices: [unknown],
    settings: defaultSettings,
    seeded: false,
  });
  assert.deepEqual(restored.devices[0], unknown);
  assert.equal(restored.devices[0].warranty[0].state, "needs-check");
  assert.equal(restored.devices[0].warranty[0].expiry, undefined);
  assert.equal(restored.devices[0].warranty[0].start, "");
});
test("unknown flags require canonical empty date and numeric zero, and legacy records still import", () => {
  const original = makeDemo()[0];
  const backup = {
    version: 1,
    devices: [original],
    settings: defaultSettings,
    seeded: false,
  };
  assert.deepEqual(validateBackup(backup).devices[0], original);
  for (const changes of [
    { purchaseDateUnknown: "true" },
    { purchasePriceUnknown: 1 },
    { purchaseDateUnknown: true },
    { purchasePriceUnknown: true, price: 100 },
    { purchaseDate: "" },
  ])
    assert.throws(() =>
      validateBackup({ ...backup, devices: [{ ...original, ...changes }] }),
    );
});
test("unknown purchase date never generates warranty dates, including a known LG delivery date", () => {
  const warranties = inferWarranty({
    ...base,
    brand: "LG",
    category: "laptop",
    purchaseDate: "",
    purchaseDateUnknown: true,
    deliveryDate: "2026-10-01",
  });
  assert.equal(warranties[0].start, "");
  assert.equal(warranties[0].expiry, undefined);
  assert.equal(warranties[0].state, "needs-check");
});
test("unknown-date backups reject generated warranty expiry and invalid reconfirmation states", () => {
  const original = makeDemo()[0];
  const unknown = { ...original, purchaseDate: "", purchaseDateUnknown: true };
  const backup = { version: 1, devices: [unknown], settings: defaultSettings };
  assert.throws(() => validateBackup(backup)); // old estimates cannot follow an unknown date.
  const warranty = {
    ...original.warranty[0],
    start: "",
    state: "needs-check" as const,
    expiry: undefined,
  };
  assert.doesNotThrow(() =>
    validateBackup({
      ...backup,
      devices: [{ ...unknown, warranty: [warranty] }],
    }),
  );
  assert.throws(() =>
    validateBackup({
      ...backup,
      devices: [
        { ...unknown, warranty: [{ ...warranty, expiry: "2027-01-01" }] },
      ],
    }),
  );
  assert.throws(() =>
    validateBackup({
      ...backup,
      devices: [
        { ...unknown, warranty: [{ ...warranty, state: "confirmed" }] },
      ],
    }),
  );
  for (const changes of [
    { reconfirmationRequired: "true" },
    { reconfirmationRequired: true, state: "confirmed" },
  ])
    assert.throws(() =>
      validateBackup({
        ...backup,
        devices: [
          { ...original, warranty: [{ ...original.warranty[0], ...changes }] },
        ],
      }),
    );
});
test("unknown purchase date permits dated repairs without inventing a purchase boundary", () => {
  const original = makeDemo()[0];
  const unknown = {
    ...original,
    purchaseDate: "",
    purchaseDateUnknown: true,
    warranty: inferWarranty({
      ...original,
      purchaseDate: "",
      purchaseDateUnknown: true,
    }),
    repairs: [
      { id: "r", part: "배터리", date: "2020-01-01", cost: 10000, note: "" },
    ],
  };
  const backup = { version: 1, devices: [unknown], settings: defaultSettings };
  assert.doesNotThrow(() => validateBackup(backup));
  assert.throws(() =>
    validateBackup({
      ...backup,
      devices: [
        {
          ...unknown,
          repairs: [{ ...unknown.repairs[0], date: "2099-01-01" }],
        },
      ],
    }),
  );
});
test("any model change and changed purchase conditions preserve official evidence for reconfirmation", () => {
  const original = makeDemo()[0];
  original.warranty[0] = {
    ...original.warranty[0],
    state: "confirmed",
    note: "제조사 조회 결과",
    checkedAt: "2026-10-01",
  };
  const official = structuredClone(original.warranty[0]);
  for (const model of [`${original.model} 정정`, "iPhone 16 Pro"]) {
    const corrected = warrantiesAfterEdit(original, {
      ...original,
      model,
    })[0];
    assert.equal(corrected.state, "needs-check");
    assert.equal(corrected.reconfirmationRequired, true);
    assert.equal(corrected.expiry, official.expiry);
    assert.equal(corrected.start, official.start);
    assert.equal(corrected.source, official.source);
    assert.equal(corrected.checkedAt, official.checkedAt);
  }
  const changed = warrantiesAfterEdit(original, {
    ...original,
    purchaseDate: "2026-11-01",
  });
  assert.equal(changed[0].state, "needs-check");
  assert.equal(changed[0].reconfirmationRequired, true);
  assert.equal(changed[0].expiry, official.expiry);
  assert.equal(changed[0].start, official.start);
  assert.equal(changed[0].source, official.source);
  assert.equal(changed[0].checkedAt, official.checkedAt);
  assert.match(changed[0].note, /제조사 조회 결과/);
  assert.match(changed[0].note, /다시 확인/);
  const changedDevice = {
    ...original,
    purchaseDate: "2026-11-01",
    warranty: changed,
  };
  assert.equal(
    calendarContent(
      [{ ...changedDevice, warranty: [changed[0]], repairs: [] }],
      [30, 7, 1],
      "2020-01-01",
    ).count,
    0,
  );
  const changedAgain = warrantiesAfterEdit(changedDevice, {
    ...changedDevice,
    country: "미국",
  });
  assert.deepEqual(changedAgain[0], changed[0]);
});
test("unknown purchase date accepts independently confirmed valid warranty but rejects estimates", () => {
  const original = makeDemo()[0];
  const unknown = {
    ...original,
    purchaseDate: "",
    purchaseDateUnknown: true,
    warranty: [{ ...original.warranty[0], state: "confirmed" as const }],
  };
  const backup = { version: 1, devices: [unknown], settings: defaultSettings };
  assert.deepEqual(
    validateBackup(backup).devices[0].warranty,
    unknown.warranty,
  );
  assert.throws(
    () =>
      validateBackup({
        ...backup,
        devices: [
          {
            ...unknown,
            warranty: [{ ...unknown.warranty[0], state: "estimated" }],
          },
        ],
      }),
    /보증 데이터/,
  );
});
test("Android-only market and device evidence reject before any imported record can be discarded", () => {
  const original = makeDemo()[0];
  const backup = {
    version: 1,
    devices: [original],
    settings: defaultSettings,
    market: { rows: [{ id: "market-1", price: 500000 }] },
  };
  const snapshot = structuredClone(backup);
  assert.throws(() => validateBackup(backup), /Android 앱에서 복원/);
  assert.deepEqual(backup, snapshot);
  for (const androidField of [{ intakeAudit: { source: "label" } }]) {
    const incoming = {
      version: 1,
      devices: [{ ...original, ...androidField }],
      settings: defaultSettings,
    };
    assert.throws(() => validateBackup(incoming), /데이터 손실을 막기 위해/);
  }
});
test("malformed optional date types and null comparisons fail with domain validation messages", () => {
  const original = makeDemo()[0];
  const backup = { version: 1, devices: [original], settings: defaultSettings };
  assert.throws(
    () =>
      validateBackup({
        ...backup,
        devices: [{ ...original, deliveryDate: false }],
      }),
    /기기 데이터/,
  );
  assert.throws(
    () =>
      validateBackup({
        ...backup,
        devices: [
          { ...original, warranty: [{ ...original.warranty[0], expiry: 0 }] },
        ],
      }),
    /보증 데이터/,
  );
  assert.throws(
    () =>
      validateBackup({
        ...backup,
        devices: [{ ...original, comparisons: [null] }],
      }),
    /비용 비교 기록/,
  );
});
test("official warranty keeps its original valid start when a new purchase date is after its expiry", () => {
  const original = makeDemo()[0];
  original.warranty = [
    {
      ...original.warranty[0],
      state: "confirmed",
      start: "2020-01-01",
      expiry: "2021-01-01",
    },
  ];
  const next = {
    ...original,
    purchaseDate: "2026-10-01",
    warranty: warrantiesAfterEdit(original, {
      ...original,
      purchaseDate: "2026-10-01",
    }),
  };
  assert.equal(next.warranty[0].start, "2020-01-01");
  assert.equal(next.warranty[0].expiry, "2021-01-01");
  assert.doesNotThrow(() =>
    validateBackup({ version: 1, devices: [next], settings: defaultSettings }),
  );
});
test("validated profiles survive backup and invalid partial profiles are rejected", () => {
  const original = makeDemo()[0];
  const profile = {
    storageGB: 256,
    batteryHealth: 88,
    grade: "good",
    usage: "통학",
    issues: "",
    inputMethod: "manual",
    checkedAt: today(),
    preparation: ["backup"],
  };
  const backup = {
    version: 1,
    devices: [{ ...original, profile }],
    settings: defaultSettings,
  };
  assert.deepEqual(validateBackup(backup).devices[0].profile, profile);
  assert.throws(
    () =>
      validateBackup({
        ...backup,
        devices: [{ ...original, profile: { batteryHealth: 90 } }],
      }),
    /기기 데이터/,
  );
});

test("reference prices round-trip, merge idempotently, and preserve conflicting content", () => {
  const first = {
    id: "price-a",
    model: "iPhone 15 Pro",
    storageGB: 256,
    grade: "good" as const,
    kind: "listing" as const,
    price: 500000,
    source: "출처",
    sourceUrl: "https://shop.example.com/items/a",
    observedAt: "2026-11-01",
  };
  const current = {
    version: 1 as const,
    devices: [],
    settings: defaultSettings,
    seeded: true,
    referencePrices: [first],
  };
  const incoming = {
    ...current,
    referencePrices: [{ ...first, price: 600000 }],
  };
  const restored = validateBackup(current);
  assert.equal(restored.referencePrices?.[0].price, first.price);
  const merged = mergeBackup(current, incoming);
  assert.equal(merged.pricesAdded, 1);
  assert.equal(merged.data.referencePrices?.length, 2);
  assert.equal(mergeBackup(merged.data, incoming).pricesAdded, 0);
  assert.equal(
    mergeBackup(merged.data, incoming).data.referencePrices?.length,
    2,
  );
  assert.throws(() =>
    validateBackup({ ...current, referencePrices: [{ ...first, price: -1 }] }),
  );
});

test("receipt kind is optional for legacy evidence and strictly validated when present", () => {
  const original = makeDemo()[0];
  const backup = { version: 1, devices: [original], settings: defaultSettings };
  assert.doesNotThrow(() => validateBackup(backup));
  for (const kind of ["receipt", "order", "label", "manual"] as const)
    assert.doesNotThrow(() =>
      validateBackup({
        ...backup,
        devices: [{ ...original, receipt: { ...original.receipt!, kind } }],
      }),
    );
  assert.throws(() =>
    validateBackup({
      ...backup,
      devices: [
        { ...original, receipt: { ...original.receipt!, kind: "unknown" } },
      ],
    }),
  );
});
