import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeIntake, type InputMethod } from "../src/intake.ts";
import { inferWarranty, parseReceipt } from "../src/domain.ts";
import { registrationProduct } from "../src/product-research.ts";
import { nonDeviceReceiptReason } from "../src/receipt-eligibility.ts";
import { extractPaperReceipt, inspectPaperReceipt, isPaperReceipt, paperWarrantyEstimate } from "../src/paper-receipt.ts";

test("paper receipts propose only a name and a valid transaction date", () => {
  assert.deepEqual(extractPaperReceipt("품 명   저소음 키보드\n[거래일시] 2024/02/29 (목) 16:20 POS 02\n결제금액: 34,000원\n구매처: 테스트 매장\n보증 12개월"),
    {productName:"저소음 키보드",purchaseDate:"2024-02-29"});
  assert.deepEqual(extractPaperReceipt("상품명 단가 수량 금액\n유선 마우스 12,000 1 12,000\n합계 12,000\n쿠폰 유효기간\n2024.05.01"),
    {productName:"유선 마우스"});
  assert.deepEqual(extractPaperReceipt("상품명 단가 수량 금액\n유선 마우스 12000 1\n키보드 30000 1\n합계 42,000\n구매일: 2024-02-30"),{});
  assert.deepEqual(extractPaperReceipt("품명 FL Studio Producer Edition\n거래일자: 2024-01-02"),{purchaseDate:"2024-01-02"});
  assert.deepEqual(extractPaperReceipt("구매일: 2024-01-01\n구매일: 2024-01-02"),{});
});

test("paper receipts read quantity-first and item-name layouts without saving amounts or ambiguous quantities", () => {
  for (const [header, row] of [
    ["품목명 수량 단가 금액", "무선 키보드 1 29,000 29,000"],
    ["상품명 수량 금액", "무선 키보드 1 29,000"],
    ["판매 내역", "품목명: 무선 키보드"],
  ]) assert.deepEqual(extractPaperReceipt(`${header}\n${row}\n합계 29,000\n거래일자: 2024-10-02`), {productName: "무선 키보드", purchaseDate: "2024-10-02"});
  for (const [header, row] of [
    ["품목명 수량 단가 금액", "무선 키보드 2 29,000 58,000"],
    ["상품명 단가 수량 금액", "무선 키보드 29,000 2 58,000"],
    ["상품명 수량 금액", "무선 키보드 1 29,000\n헤드셋 1 50,000"],
  ]) assert.equal(extractPaperReceipt(`${header}\n${row}\n합계 58,000`).productName, undefined);
});

test("known exact Logitech paper names use sourced new-product policies with manual duration overriding", () => {
  const purchaseDate = "2024-10-02";
  assert.deepEqual(paperWarrantyEstimate({productName: "로지텍 MX Keys S 무선 키보드", purchaseDate}), {expiry: "2025-10-02", basis: "policy"});
  assert.deepEqual(paperWarrantyEstimate({productName: "Logitech G435 LIGHTSPEED 헤드셋", purchaseDate}), {expiry: "2026-10-02", basis: "policy"});
  assert.deepEqual(paperWarrantyEstimate({productName: "로지텍 MX Keys S", purchaseDate, warrantyMonths: 6}), {expiry: "2025-04-02", basis: "period"});
  for (const productName of ["MX Keys S", "로지텍 MX Keys S 케이스", "중고 로지텍 MX Keys S", "로지텍 미확인 모델"]) assert.equal(paperWarrantyEstimate({productName, purchaseDate}), undefined);
});

test("model labels without a colon accept only an explicit plausible model candidate", () => {
  for (const method of ["label", "order"] as const) {
    for (const value of ["모델명 A3047", "Model No.\nA3047", "모델번호:\nA3047"]) assert.equal(normalizeIntake(value, method).fields.model, "A3047");
    assert.equal(normalizeIntake("모델명\nMX Keys S", method).fields.model, "MX Keys S");
    for (const value of ["모델명\n일련번호 ABC123", "Model\nOrder ABC123", "모델번호\n2024-10-02", "Model\n1234567890", "모델명\n상품명: ABC123", "모델명 A3047\n모델번호 A3048"]) assert.equal(normalizeIntake(value, method).fields.model, undefined, value);
  }
  assert.equal(normalizeIntake("모델명\nA3047\n구매일: 2024-10-02", "label").fields.purchaseDate, undefined);
});

test("paper POS headers need a terminal, a valid transaction timestamp and consistent dates", () => {
  const till = "[POS 0123] ~~ 2024.02,29 19:56:02";
  assert.equal(extractPaperReceipt(till).purchaseDate, "2024-02-29");
  assert.equal(extractPaperReceipt("[POS 00042-] 2024/07/03 18:02").purchaseDate, "2024-07-03");
  for (const source of [
    "쿠폰 유효기간\n" + till,
    "제조일자\n" + till,
    "[POS 0123] 2024.02.30 10:11",
    "[POS 0123] 2024.02.29 28:88",
    till + "\n구매일: 2024-02-28",
    till + "\n[POS 4321] 2024-03-01 08:14",
    till + "\n2024.03.01 08:14",
  ]) assert.equal(extractPaperReceipt(source).purchaseDate, undefined);
});

test("receipt-title dates and a POS product over a unit-price row require unambiguous transaction evidence", () => {
  const header = "상품 내역  수량  금액";
  const table = header + "\n라온 M7 무선 마우스\n단가 32.000  1  32,000";
  const date = "일자 2026/03/09 10:47";
  assert.deepEqual(extractPaperReceipt("판매 영수증\n" + date + "\n" + table + "\n할인 -3,300원"), {
    productName: "라온 M7 무선 마우스", purchaseDate: "2026-03-09"
  });
  for (const source of [
    table.replace("1  32,000", "2  64,000"),
    table + "\n다른 마우스\n단가 3,000 1 3,000",
    header + "\n라온 M7 무선 마우스\n불분명한 줄",
  ]) assert.equal(extractPaperReceipt(source).productName, undefined);
  for (const source of [date, "쿠폰 만료\n" + date, "판매 영수증\n일자 2026/03/09 98:59"]) {
    assert.equal(extractPaperReceipt(source).purchaseDate, undefined);
  }
});

test("paper inspection classifies only the product and keeps only its name and transaction date", () => {
  const otherRows = "\n구매일: 2024-10-03\n구매처: FL Studio 소프트웨어\n모델명: MODEL-X\n일련번호: S-700\n결제 금액: 29,000원\n카드번호: 4321\n보증 기간: 12개월";
  assert.deepEqual(inspectPaperReceipt("품명: 가상 키보드" + otherRows), {
    details: { productName: "가상 키보드", purchaseDate: "2024-10-03" },
  });
  for (const product of [
    "품 명 FL Studio Producer Edition",
    "상품: FL Studio Producer Edition",
    "상품명 단가 수량 금액\nFL Studio 소프트웨어 29000 1\n합계 29000",
  ]) {
    const inspection = inspectPaperReceipt(product + otherRows);
    assert.match(inspection.issue ?? "", /소프트웨어/);
    assert.deepEqual(inspection.details, { purchaseDate: "2024-10-03" });
  }
  assert.deepEqual(inspectPaperReceipt("상품명: FL Studio\n상품명: 키보드" + otherRows), {
    details: { purchaseDate: "2024-10-03" },
  });
});

test("paper warranty needs a transaction date and an explicit period or a supported handset", () => {
  assert.deepEqual(paperWarrantyEstimate({purchaseDate:"2024-01-31",warrantyMonths:1}),
    {basis:"period",expiry:"2024-02-29"});
  assert.deepEqual(paperWarrantyEstimate({purchaseDate:"2024-02-29",productName:"iPhone 15 Pro"}),
    {basis:"policy",expiry:"2026-02-28"});
  assert.deepEqual(paperWarrantyEstimate({purchaseDate:"2024-05-20",productName:"갤럭시 S24 울트라"}),
    {basis:"policy",expiry:"2026-05-20"});
  assert.deepEqual(paperWarrantyEstimate({purchaseDate:"2024-05-20",productName:"아이폰 15",warrantyMonths:6}),
    {basis:"period",expiry:"2024-11-20"});
  for (const productName of ["아이폰 15 케이스","갤럭시 S24 중고","키보드",""]) {
    assert.equal(paperWarrantyEstimate({purchaseDate:"2024-05-20",productName}), undefined);
  }
  for (const warrantyMonths of [0, -1, 1.5, 1201, Infinity]) {
    assert.equal(paperWarrantyEstimate({purchaseDate:"2024-01-31",productName:"iPhone 15",warrantyMonths}),undefined);
  }
  assert.equal(paperWarrantyEstimate({warrantyMonths:12}),undefined);
  assert.equal(paperWarrantyEstimate({productName:"iPhone 15",purchaseDate:"2099-01-01"}),undefined);
});

test("paper photo mode excludes PDFs, orders and product labels even when they have an image", () => {
  const photo = {uri:"data:image/png;base64,ffff",name:"receipt.png",createdAt:"2025-01-01"};
  assert.ok(isPaperReceipt(photo));
  assert.ok(isPaperReceipt({...photo,uri:"file:///receipts/photo.jpg"}));
  assert.equal(isPaperReceipt({...photo,kind:"label"}),false);
  assert.equal(isPaperReceipt({...photo,kind:"order"}),false);
  assert.equal(isPaperReceipt({...photo,uri:"data:application/pdf;base64,ffff",mime:"image/jpeg"}),false);
  assert.equal(isPaperReceipt(undefined),false);
});

test("receipt eligibility uses the purchased item in a wrapped NAVER row", () => {
  const receipt = [
    "구매영수증",
    "상품명 공식판매처 FL Studio Producer",
    "교육 에디션과 강좌 패키지",
    "회사명 NAVER FINANCIAL",
    "합계 12,000원",
  ].join("\n");
  assert.match(nonDeviceReceiptReason(receipt) ?? "", /소프트웨어.*전자기기/);
  assert.equal(
    nonDeviceReceiptReason(normalizeIntake(receipt, "order")),
    nonDeviceReceiptReason(receipt),
  );
});

test("clearly identified digital products, vouchers and ordinary goods prompt for another receipt", () => {
  for (const name of [
    "예시 음원 편집 플러그인",
    "마이크로소프트 오피스 영구 라이선스",
    "노트북용 소프트웨어",
    "키보드 매핑 소프트웨어",
    "공연장 1일 이용권",
    "이벤트 모바일 상품권",
    "아이스 아메리카노",
    "면 티셔츠",
  ])
    assert.ok(nonDeviceReceiptReason("상품명: " + name), name);
});

test("device bundles, unrecognized names, store text and mixed receipts do not block a device", () => {
  for (const receipt of [
    "상품명: 기계식 키보드",
    "상품명: MIDI 키보드 + FL Studio 소프트웨어 포함",
    "상품명: ABC 오디오 인터페이스 (DAW 플러그인 증정)",
    "상품명: FL Studio 전용 미디 패드",
    "상품명: 예시 프로 기계 장치 (소프트웨어 라이선스 제공)",
    "상품명: Example Unit 405 + e-book",
    "상품명: 전자책 리더기",
    "상품명: 면 티셔츠 프린터",
    "상품명: Studio Pack XL",
    "구매처: FL Studio 소프트웨어 공식몰\n상품명: 새 입력 장치",
    "회사명: FL Studio\n서명: 디지털 콘텐츠\n합계 25,000원",
    "상품명: 가상 구독권\n상품명: 키보드\n합계 20,000원",
  ])
    assert.equal(nonDeviceReceiptReason(receipt), undefined, receipt);
  for (const method of ["label", "manual"] as const)
    assert.equal(
      nonDeviceReceiptReason(normalizeIntake("제품명: 가상 구독권", method)),
      undefined,
    );
});

test("oversized receipt text produces the intake message in the editor without throwing", () => {
  assert.match(
    nonDeviceReceiptReason("x".repeat(30001)) ?? "",
    /입력 원문.*30,000자/,
  );
  assert.match(
    nonDeviceReceiptReason("㍿".repeat(10000)) ?? "",
    /정리한 입력 원문.*30,000자/,
  );
});

test("NAVER purchase receipts keep wrapped option text and omit following company and signature rows", () => {
  const cases = [
    [
      "상품명     예시 입력장치 기획 한\n    정판, 봄 에디션 42g",
      "예시 입력장치 기획 한정판, 봄 에디션 42g",
    ],
    [
      "상품명\n예시 녹음 편집기 세트\n    확장 패키지",
      "예시 녹음 편집기 세트 확장 패키지",
    ],
  ];
  for (const [printed, expected] of cases) {
    const text = [
      "구매영수증",
      "주문 날짜 2025.03.21 10:00:00",
      printed,
      "회사명 NAVER FINANCIAL",
      "서명 가상 서명",
      "합계 21,500원",
    ].join("\n");
    for (const method of ["order", "receipt"] as const) {
      const { fields } = normalizeIntake(text, method);
      assert.equal(fields.name, expected);
      assert.equal(fields.price, 21500);
      assert.equal(fields.purchaseDate, "2025-03-21");
      assert.equal(fields.model, undefined);
    }
    assert.equal(parseReceipt(text).name, expected);
  }
});

test("a pasted order label and its next-line value yield the same keyboard and warranty as a single line", () => {
  const name = "로지텍 MX Keys S 무선 키보드";
  for (const product of [
    "상품명: " + name,
    "상품명\n" + name,
    "상 품 명：\r\n\r\n  " + name,
    "제품명\n" + name,
    "Product Name:\n" + name,
  ]) {
    const text = ["네이버페이 구매 영수증", product, "모델명: MX Keys S", "제조사: Logitech",
      "구매일: 2026-09-15", "결제 금액: 149,000원"].join("\n");
    const { fields, suggestedBrand } = normalizeIntake(text, "order");
    assert.deepEqual(fields, { name, model: "MX Keys S", purchaseDate: "2026-09-15", price: 149000 });
    assert.equal(suggestedBrand, "Logitech");
    const device = registrationProduct(fields);
    assert.deepEqual(device, { model: "MX Keys S", category: "keyboard" });
    const warranty = inferWarranty({ ...device, brand: suggestedBrand!, purchaseDate: fields.purchaseDate!,
      country: "대한민국", condition: "new" })[0];
    assert.equal(warranty.state, "estimated");
    assert.equal(warranty.expiry, "2027-09-15");
  }
  assert.deepEqual(registrationProduct({ name: "집에서 쓰는 기기", model: "MX Keys S" }),
    { model: "MX Keys S", category: "keyboard" });
  assert.deepEqual(registrationProduct({ name: "로지텍 MX Keys S" }),
    { model: "MX Keys S", category: "keyboard" });
  const unknown = registrationProduct({ name: "로지텍 미확인 기기", model: "QA-901" });
  assert.equal(unknown.category, "other");
  assert.equal(inferWarranty({ ...unknown, brand: "Logitech", country: "대한민국",
    purchaseDate: "2026-09-15", condition: "new" })[0].expiry, undefined);
});

test("split product fields preserve item boundaries and do not use another field or a sensitive value", () => {
  for (const line of [
    "모델명: MX Keys S", "주문 번호", "카드번호", "배송지: 테스트 주소", "사업자등록번호",
    "구매일 2026-09-15", "합계 149,000원", "149,000원", "2026년 9월 15일",
    "person@example.test", "https://example.test/track", "010-0000-0000",
  ]) {
    const text = "상품명\n" + line + "\n구매일: 2026-09-15";
    assert.equal(normalizeIntake(text, "order").fields.name, undefined, line);
  }
  const last = normalizeIntake("네이버쇼핑\n상품명\n로지텍 MX Keys S", "order");
  assert.equal(last.fields.name, "로지텍 MX Keys S");
  const multi = normalizeIntake("상품명\n키보드\n제품명\n마우스\n합계: 100,000원", "order");
  assert.equal(multi.fields.name, undefined);
  assert.equal(multi.fields.price, undefined);
  assert.match(multi.warnings.join(" "), /여러/);
  assert.match(nonDeviceReceiptReason("상품명\nFL Studio Producer Edition") ?? "", /디지털/);
  assert.equal(normalizeIntake("상품명\n로지텍 MX Keys S", "label").fields.name, undefined);
});

test("repeated wrap labels retain the multi-item guard and optional discount in a title stays a title", () => {
  const oneItem =
    "상품명 할인 상품 테스트\n패키지\n회사명 NAVER FINANCIAL\n합계 32,000원";
  assert.equal(normalizeIntake(oneItem, "order").fields.price, 32000);
  for (const multi of [
    "상품명 예시 두 번째",
    "상품명: 예시 두 번째",
    "수량 2",
  ]) {
    const result = normalizeIntake(
      oneItem.replace("회사명", multi + "\n회사명"),
      "order",
    );
    assert.equal(result.fields.name, undefined);
    assert.equal(result.fields.price, undefined);
    assert.match(result.warnings.join(" "), /여러/);
  }
});

test("do not absorb arbitrary trailing text into an unbounded product or an unrelated label", () => {
  const partial = "회사명 NAVER FINANCIAL\n상품명: 가상 제품\n문의는 판매처로";
  assert.equal(normalizeIntake(partial, "receipt").fields.name, "가상 제품");
  assert.equal(
    normalizeIntake("제품명 기록\n메모", "label").fields.name,
    undefined,
  );
});

test("invalid purchase-date evidence keeps identity and warns instead of importing a manufacture date", () => {
  const parsed = normalizeIntake(
    "상품명: Galaxy S24\n모델명: Galaxy S24\n일련번호: SERIAL-001\n구매일: 2026.02.31\n제조일: 2026.01.01\n구매처: 테스트 매장\n결제 금액: 500,000원",
    "order",
  );
  assert.deepEqual(parsed.fields, {
    name: "Galaxy S24",
    model: "Galaxy S24",
    serial: "SERIAL-001",
    store: "테스트 매장",
    price: 500000,
  });
  assert.match(parsed.warnings.join(" "), /구매일.*다른 날짜로 대체하지/);
});

test("joined purchase and manufacture date labels preserve identity without accepting the manufacture date", () => {
  const parsed = normalizeIntake(
    "상품명: Galaxy S24\n모델명: Galaxy S24\n구매일: 2026.02.31 제조일: 2026.01.01\n결제 금액: 500,000원",
    "order",
  );
  assert.equal(parsed.fields.purchaseDate, undefined);
  assert.equal(parsed.fields.name, "Galaxy S24");
  assert.equal(parsed.fields.model, "Galaxy S24");
  assert.equal(parsed.fields.price, 500000);
  assert.match(parsed.warnings.join(" "), /다른 날짜로 대체하지/);
});

test("separate foreign currency metadata suppresses price without suppressing identity or valid purchase date", () => {
  const parsed = normalizeIntake(
    "상품명: iPhone 15\n모델명: iPhone 15\n일련번호: SERIAL-001\n구매일: 2026.10.01\nCurrency: USD\nAmount Paid: 900",
    "order",
  );
  assert.deepEqual(parsed.fields, {
    name: "iPhone 15",
    model: "iPhone 15",
    serial: "SERIAL-001",
    purchaseDate: "2026-10-01",
  });
  assert.match(parsed.warnings.join(" "), /통화.*원화/);
});

test("payment-only warnings retain valid product identity and purchase date", () => {
  const identity =
    "상품명: 단일 테스트 기기\n모델명: TEST-001\n일련번호: SERIAL-001\n구매일: 2026.10.01\n구매처: 테스트 매장";
  for (const amounts of [
    "합계: 1,000,000원\n할인: 100,000원",
    "합계: 1,000,000원\n결제 금액: 9O0,000원",
    "결제 금액: 900,000원\nAmount Paid: 800,000 KRW",
  ]) {
    const parsed = normalizeIntake(`${identity}\n${amounts}`, "order");
    assert.deepEqual(parsed.fields, {
      name: "단일 테스트 기기",
      model: "TEST-001",
      serial: "SERIAL-001",
      purchaseDate: "2026-10-01",
      store: "테스트 매장",
    });
    assert.ok(parsed.warnings.length);
    assert.equal(parsed.requiresReview, true);
  }
});

test("actual paid amount wins without inventing a per-item amount or losing exact model", () => {
  const parsed = normalizeIntake(
    "상품명: 단일 기기\n모델명: EXACT-001\n일련번호: SERIAL-001\n합계: 1,000,000원\n할인: 100,000원\n최종 결제금액: 900,000원",
    "receipt",
  );
  assert.deepEqual(parsed.fields, {
    name: "단일 기기",
    model: "EXACT-001",
    serial: "SERIAL-001",
    price: 900000,
  });
  assert.deepEqual(parsed.warnings, []);
});

test("local duplicate labels still suppress identity even alongside payment warnings", () => {
  const parsed = normalizeIntake(
    "Product: 기기\nProduct: 액세서리\nModel No.: MODEL-001\nS/N: FIRST-001\n결제 금액: 900,000원\n실결제: 미확인",
    "order",
  );
  for (const key of ["name", "model", "serial", "price"] as const)
    assert.equal(parsed.fields[key], undefined);
  assert.match(parsed.warnings.join(" "), /여러 상품명/);
});

test("label identity survives unrelated monetary warnings without importing purchase facts", () => {
  const parsed = normalizeIntake(
    "제품명: 라벨 기기\n모델명: LABEL-001\n일련번호: SERIAL-001\n구매일: 2026.10.01\n합계: 1,000,000원\n쿠폰: 100,000원",
    "label",
  );
  assert.deepEqual(parsed.fields, {
    name: "라벨 기기",
    model: "LABEL-001",
    serial: "SERIAL-001",
  });
  assert.ok(parsed.warnings.length);
});

test("receipt candidates keep explicit product name separate from exact model", () => {
  const result = normalizeIntake(
    "상품명: Galaxy Tab S10\n모델명: SM-X820\n일련번호: R9ABCDE1234\n구매일: 2026.10.10\n구매처: 삼성닷컴\n결제 금액: 890,000원",
    "receipt",
  );
  assert.equal(result.method, "receipt");
  assert.equal(result.requiresReview, true);
  assert.deepEqual(result.fields, {
    name: "Galaxy Tab S10",
    model: "SM-X820",
    serial: "R9ABCDE1234",
    purchaseDate: "2026-10-10",
    store: "삼성닷컴",
    price: 890000,
  });
  assert.deepEqual(result.warnings, []);
});

test("NFKC, zero width characters, BOM and CR-only line breaks normalize without joining fields", () => {
  const result = normalizeIntake(
    "\ufeff상품명： 테스트\r모\u200b델명： ＳＭ－Ｘ８２０\rＳ／Ｎ： ＡＢＣ１２３\r구매일： ２０２６．１０．１０\r합계： １２３，０００원",
    "order",
  );
  assert.equal(result.fields.model, "SM-X820");
  assert.equal(result.fields.serial, "ABC123");
  assert.equal(result.fields.price, 123000);
  assert.equal(result.fields.purchaseDate, "2026-10-10");
  assert.equal(result.fields.name, "테스트");
});

test("label method never returns purchase facts even when manufacturing and total lines look like a receipt", () => {
  const result = normalizeIntake(
    "제품명: Test Phone\n모델번호: T-100\nS/N: ABC123\n제조일: 2026-01-01\n구매일: 2026-02-02\n총 결제 금액: 100,000원\n판매처: 테스트매장",
    "label",
  );
  assert.deepEqual(result.fields, {
    name: "Test Phone",
    model: "T-100",
    serial: "ABC123",
  });
  assert.match(result.warnings.join(" "), /라벨.*구매일/);
});

test("model-only and product-only input do not invent the other field", () => {
  const model = normalizeIntake("Model No.: ABC-123", "label");
  assert.deepEqual(model.fields, { model: "ABC-123" });
  const product = normalizeIntake("상품명: 최신 스마트폰", "order");
  assert.equal(product.fields.name, "최신 스마트폰");
  assert.equal(product.fields.model, undefined);
  assert.doesNotMatch(product.warnings.join(" "), /모델명/);
  for (const placeholder of ["", "—", "미확인", "정보 없음", "N/A"]) {
    assert.equal(
      normalizeIntake(`모델명: ${placeholder}`, "label").fields.model,
      undefined,
    );
  }
});

test("multiple products suppress first-item name, model, serial and receipt total", () => {
  for (const method of [
    "receipt",
    "order",
    "label",
    "manual",
  ] as InputMethod[]) {
    const result = normalizeIntake(
      "상품명: Galaxy Tab S10\n모델명: SM-X820\n일련번호: FIRST123\n상품명: AirPods Pro\n모델명: A3047\n합계: 1,200,000원\n구매처: 테스트매장\n구매일: 2026-10-10",
      method,
    );
    for (const field of ["name", "model", "serial", "price"] as const)
      assert.equal(result.fields[field], undefined, `${method}: ${field}`);
    assert.match(result.warnings.join(" "), /여러/);
  }
});

test("quantity and duplicated product lines keep the conservative multi-item warning", () => {
  for (const source of [
    "상품명: 같은 제품\n상품명: 같은 제품",
    "상품명: Galaxy Phone\n수량: 2",
    "상품명: Galaxy Phone\n총 3개",
    "상품명: Galaxy Phone 2개",
    "모델번호: SM-1\nModel No.: SM-2",
  ]) {
    const result = normalizeIntake(
      `${source}\nS/N: FIRST123\n합계: 600,000원`,
      "receipt",
    );
    assert.equal(result.fields.price, undefined);
    assert.equal(result.fields.name, undefined);
    assert.equal(result.fields.model, undefined);
    assert.equal(result.fields.serial, undefined);
    assert.match(result.warnings.join(" "), /여러/);
  }
});

test("malformed labels cannot read the next line or a nested serial label as the model", () => {
  for (const source of [
    "모델명:\n일련번호: ABC123",
    "모델명: 일련번호: ABC123",
    "비고 모델명: ABC123",
    "모델명: N/A",
  ]) {
    const result = normalizeIntake(source, "label");
    assert.equal(result.fields.model, undefined);
    assert.equal(result.fields.name, undefined);
  }
  const repeated = normalizeIntake(
    "모델명: SM-1\n일련번호: A\n일련번호: B",
    "label",
  );
  assert.equal(repeated.fields.model, "SM-1");
  assert.equal(repeated.fields.serial, undefined);
  assert.match(repeated.warnings.join(" "), /일련번호가 여러/);
});

test("empty manual input still requires review and contains no invented candidates", () => {
  const result = normalizeIntake(" \n\t", "manual");
  assert.deepEqual(result.fields, {});
  assert.equal(result.requiresReview, true);
});

test("invalid dates stay absent and bounded source/type/method checks reject unsafe inputs", () => {
  assert.equal(
    normalizeIntake("구매일: 2026-02-31", "order").fields.purchaseDate,
    undefined,
  );
  assert.doesNotThrow(() => normalizeIntake("a".repeat(30000), "manual"));
  assert.throws(() => normalizeIntake("a".repeat(30001), "manual"), /30,000/);
  assert.throws(() => normalizeIntake("㍿".repeat(10000), "manual"), /30,000/);
  assert.throws(
    () => normalizeIntake(null as unknown as string, "manual"),
    /30,000/,
  );
  assert.throws(
    () => normalizeIntake("", "unsupported" as InputMethod),
    /입력 방법/,
  );
});
test("explicit manufacturer takes precedence and short brand fragments do not select a service center", () => {
  const receipt = (name: string, manufacturer?: string) =>
    normalizeIntake(
      [`상품명: ${name}`, manufacturer ? `제조사: ${manufacturer}` : ""].join(
        "\n",
      ),
      "order",
    ).suggestedBrand;
  assert.equal(receipt("Elgato Stream Deck MK.2"), undefined);
  assert.equal(receipt("Program Controller"), undefined);
  assert.equal(receipt("Elgato Stream Deck MK.2", "Elgato"), "기타");
  assert.equal(receipt("LG gram 호환 액세서리", "Elgato"), "기타");
  assert.equal(receipt("QA-250", "LG전자"), "LG");
  for (const name of ["LG 그램 17", "LGgram 16", "gram17"])
    assert.equal(receipt(name), "LG", name);
  assert.equal(receipt("GalaxyS24"), "Samsung");
  assert.equal(receipt("iPhone 15 Pro"), "Apple");
  assert.equal(receipt("로지텍 키보드"), "Logitech");
});
