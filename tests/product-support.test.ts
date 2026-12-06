import assert from "node:assert/strict";
import test from "node:test";
import { addYears, isDate } from "../src/domain.ts";
import {
  estimateProductWarranty,
  getProductSupport,
} from "../src/product-support.ts";

const device = {
  brand: "Logitech",
  category: "keyboard",
  model: "로지텍 MX Keys S 무선 키보드",
  country: "대한민국",
  condition: "new",
  purchaseDate: "2024-02-29",
};
const calendar = { addYears, isDate, today: () => "2026-12-02" };

test("the exact keyboard maps to its domestic specification; the receipt date determines the estimated anniversary", () => {
  const estimate = estimateProductWarranty(device, calendar);
  assert.equal(estimate?.expiry, "2025-02-28");
  assert.equal(estimate?.state, "estimated");
  assert.equal(
    estimate?.source,
    "https://www.logitech.com/ko-kr/shop/p/mx-keys-s",
  );
  assert.equal(estimate?.checkedAt, "2026-12-02");
});

test("distinct models, accessories, product types and unsupported purchase conditions keep the term unconfirmed", () => {
  for (const change of [
    { model: "MX Keys S for Mac" },
    { model: "MX Keys S 키스킨" },
    { model: "MX Keys" },
    { model: "MX Keys S / MX Keys Mini" },
    { brand: "Samsung" },
    { category: "audio" },
    { purchaseDateUnknown: true },
    { country: "미국" },
    { condition: "used" },
    { condition: "refurbished" },
    { purchaseDate: "2028-01-01" },
    { purchaseDate: "2025-02-29" },
  ])
    assert.equal(
      estimateProductWarranty({ ...device, ...change }, calendar),
      undefined,
    );
  const headset = estimateProductWarranty(
    { ...device, model: "Logitech G PRO X 2 LIGHTSPEED", category: "audio" },
    calendar,
  );
  assert.equal(headset?.expiry, "2026-02-28");
});

test("legacy other-brand Sony records match only a complete headset; no generic headphone warranty term is assumed", () => {
  const sony = {
    brand: "기타",
    category: "audio",
    model: "소니 WH-1000XM5 헤드폰",
  };
  const result = getProductSupport(sony);
  assert.equal(
    result.partsUrl,
    "https://store.sony.co.kr/product-view/113368333",
  );
  assert.ok(result.serviceUrl?.includes("Service-AsCenter"));
  assert.ok(result.warrantyUrl);
  assert.equal(result.policy, undefined);
  assert.equal(
    getProductSupport({ ...sony, model: "WH-1000XM5 호환 이어패드" }).partsUrl,
    undefined,
  );
  assert.equal(
    getProductSupport({ ...sony, brand: "HP" }).serviceUrl,
    undefined,
  );
  assert.equal(
    getProductSupport({ ...sony, model: "WH-1000XM50" }).partsUrl,
    undefined,
  );
});

test("maker-marked keyboard models open the Korean Keychron desk or the worldwide AULA contact", () => {
  const keyboard = {
    brand: "기타",
    category: "keyboard",
    model: "키크론 K8 Pro 기계식 키보드",
  };
  const keychron = getProductSupport(keyboard);
  assert.equal(keychron.serviceUrl, "https://keychron.kr/as/");
  assert.match(keychron.serviceLabel ?? "", /코리아 A\/S/);
  assert.equal(keychron.policy, undefined);
  for (const model of [
    "AULA F108",
    "독거미 F87 Pro",
    "AULA F99 유무선 기계식 키보드",
  ]) {
    const aula = getProductSupport({ ...keyboard, model });
    assert.equal(aula.serviceUrl, "https://www.aulastar.com/contact/");
    assert.match(aula.serviceLabel ?? "", /글로벌/);
    assert.equal(aula.policy, undefined);
  }
  for (const model of [
    "K8 Pro",
    "F87 Pro",
    "키크론 K8 Pro 호환 키캡",
    "AULA F75 팜레스트",
    "내가 쓰는 키크론",
  ]) {
    assert.equal(
      getProductSupport({ ...keyboard, model }).serviceUrl,
      undefined,
    );
  }
  assert.equal(
    getProductSupport({ ...keyboard, brand: "HP" }).serviceUrl,
    undefined,
  );
  assert.equal(
    getProductSupport({ ...keyboard, category: "audio" }).serviceUrl,
    undefined,
  );
});
