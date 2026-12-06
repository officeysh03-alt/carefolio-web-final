import assert from "node:assert/strict";
import test from "node:test";
import { homePreview } from "../src/home-preview.ts";

test("home previews use the part for the coded AirPods sample and its dated official source", () => {
  const { earbuds, part } = homePreview();
  assert.equal(earbuds, "AirPods Pro 2 · A3047");
  assert.equal(part?.price, 19000);
  assert.match(part!.checkedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new URL(part!.url).hostname, "www.apple.com");
  assert.equal(part!.source, "Apple Store");
});

test("the sample warranty is calculated from a fictional purchase and links to the correct maker", () => {
  const { keyboard, purchaseDate, expiry, policy, serviceUrl } = homePreview();
  assert.equal(keyboard, "MX Keys S");
  assert.equal(purchaseDate, "2026-05-24");
  assert.equal(policy?.years, 1);
  assert.equal(expiry, "2027-05-24");
  assert.match(
    policy!.source,
    /^https:\/\/www\.logitech\.com\/ko-kr\/shop\/p\/mx-keys-s/,
  );
  assert.match(
    serviceUrl!,
    /^https:\/\/support\.logi\.com\/hc\/ko\/articles\//,
  );
});

test("example repair costs use the resale recommendation and never change the next visitor's default", () => {
  for (const [cost, expected] of [
    [30000, 70000],
    [50000, 50000],
    [30000, 70000],
  ]) {
    const { resale, normalPriceWon } = homePreview(cost);
    assert.equal(resale.status, "ready");
    assert.equal(normalPriceWon, 100000);
    assert.equal(resale.suggested, expected);
    assert.equal(resale.deduction, cost);
  }
  assert.equal(homePreview().repairWon, 30000);
  assert.equal(homePreview(110000).resale.status, "needs-appraisal");
});
