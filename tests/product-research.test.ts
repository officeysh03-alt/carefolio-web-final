import test from "node:test";
import assert from "node:assert/strict";
import {
  knownReceiptModel,
  domesticSearchQuery,
  refreshedWarranty,
  researchItem,
  researchKey,
} from "../src/product-research.ts";
import { inferWarranty, type Device } from "../src/domain.ts";

const keyboard: Device = {
  id: "test",
  name: "책상 위 키보드",
  brand: "Logitech",
  model: "MX Keys S",
  category: "keyboard",
  country: "대한민국",
  condition: "new",
  purchaseDate: "2025-10-01",
  store: "판매점",
  price: 150000,
  serial: "PRIVATE-1234",
  repairs: [],
  warranty: [],
};
test("domestic price and replacement searches use only model identity and capacity", () => {
  const item = researchItem(keyboard)!;
  assert.equal(domesticSearchQuery(item, "used"), "Logitech MX Keys S 키보드 중고 거래 가격");
  assert.equal(domesticSearchQuery(item, "parts"), "Logitech MX Keys S 키보드 호환 교체 부품 가격");
  assert.equal(domesticSearchQuery(item, "alternatives"), "Logitech MX Keys S 키보드 동급 대체 제품 비교");
  const phone = {...item, model: "Galaxy S24", name: "PRIVATE", category: "phone" as const, brand: "Samsung" as const, storageGB: 256};
  assert.equal(domesticSearchQuery(phone, "used"), "Samsung Galaxy S24 스마트폰 256GB 중고 거래 가격");
  assert.doesNotMatch(domesticSearchQuery({...phone, model: "Samsung Galaxy S24 256GB"}, "parts"), /Samsung Samsung|256GB.*256GB|PRIVATE/);
});
test("an AirPods receipt can supply the model without sending accessory titles or conflicting generations", () => {
  assert.deepEqual(knownReceiptModel("애플 에어팟 프로 2세대 (A3047)"), {
    model: "AirPods Pro 2 · A3047",
    category: "audio",
  });
  assert.deepEqual(knownReceiptModel("AirPods Pro 2"), {
    model: "AirPods Pro 2",
    category: "audio",
  });
  for (const name of [
    "에어팟 프로 2 · A3063",
    "AirPods Pro 2 호환 케이스",
    "A3047",
  ]) {
    assert.equal(knownReceiptModel(name), undefined, name);
  }
});
test("lookup derives a model from a single electronic receipt without transmitting a nickname, serial or vendor", () => {
  const d: Device = {
    ...keyboard,
    model: "",
    receipt: {
      kind: "order",
      name: "receipt.txt",
      createdAt: "2025-10-01",
      text: "상품명: 로지텍 MX Keys S 키보드\n주문번호: PRIVATE-0123\n구매처: 판매점",
    },
  };
  assert.deepEqual(researchItem(d), {
    category: "keyboard",
    name: "MX Keys S",
    model: "MX Keys S",
    brand: "Logitech",
    storageGB: undefined,
  });
  assert.equal(
    researchItem({
      ...d,
      receipt: {
        ...d.receipt!,
        kind: "receipt",
        uri: "data:image/png;base64,foo",
      },
    }),
    undefined,
  );
  assert.equal(researchItem({ ...d, model: "private-1234" }), undefined);
  assert.equal(researchItem({ ...d, model: "example@example.com" }), undefined);
  assert.equal(knownReceiptModel("MX Keys S 호환 키스킨"), undefined);
  assert.equal(
    knownReceiptModel("독거미 F87 Pro 키보드")?.model,
    "AULA F87 Pro",
  );
  assert.equal(
    knownReceiptModel("키크론 B6 Pro 키보드")?.model,
    "Keychron B6 Pro",
  );
  const ref = researchItem(keyboard)!;
  const withName = (name: string) =>
    researchItem({
      ...d,
      receipt: { ...d.receipt!, text: "상품명: " + name },
    })?.model;
  assert.equal(withName("한성컴퓨터 무접점 키보드 GK898B"), "GK898B");
  assert.equal(withName("GK898B 키보드 호환 키캡"), undefined);
  assert.equal(withName("키보드 GK898B / GK868B"), undefined);
  assert.notEqual(
    researchKey({ ...ref, storageGB: 128 }),
    researchKey({ ...ref, storageGB: 256 }),
  );
});
test("updated manufacturer terms retain direct and pending confirmations and do not estimate foreign or unknown purchases", () => {
  const initial = inferWarranty(keyboard)[0];
  const policy = { years: 2, source: initial.source, checkedAt: "2026-12-02" };
  const d = { ...keyboard, warranty: [initial] };
  assert.equal(
    refreshedWarranty(d, policy, "2026-12-02")?.expiry,
    "2027-10-01",
  );
  for (const override of [
    { country: "미국" },
    { condition: "used" as const },
    { purchaseDateUnknown: true },
  ])
    assert.equal(
      refreshedWarranty({ ...d, ...override }, policy, "2026-12-02"),
      undefined,
    );
  for (const change of [
    { state: "confirmed" as const },
    { reconfirmationRequired: true },
    { note: "사용자가 직접 입력한 예상 날짜입니다." },
  ])
    assert.equal(
      refreshedWarranty(
        { ...d, warranty: [{ ...initial, ...change }] },
        policy,
        "2026-12-02",
      ),
      undefined,
    );
  assert.equal(
    refreshedWarranty(
      d,
      { ...policy, source: "https://example.com" },
      "2026-12-02",
    ),
    undefined,
  );
});
