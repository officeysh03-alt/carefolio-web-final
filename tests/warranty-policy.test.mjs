import assert from "node:assert/strict";
import test from "node:test";
import { lookupWarranty } from "../netlify/functions/warranty-policy.mjs";

const source = "https://www.logitech.com/ko-kr/shop/p/mx-keys-s";
const page = (
  heading = "MX Keys S",
  warranty = "1년 제한 하드웨어 보증",
  canonical = source,
) =>
  `<link rel="canonical" href="${canonical}"/><h1 class="heading">${heading}</h1><script>specsAndRequirements:{warranty:"${warranty}"}</script>`;
const request = (model = "MX Keys S") =>
  new Request(
    "https://carefolio.example/.netlify/functions/warranty-policy?" +
      new URLSearchParams({ model, brand: "Logitech", category: "keyboard" }),
  );
const serve = (html) =>
  new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });

test("the current term comes from the official page and refreshed observation time", async () => {
  const result = await lookupWarranty(request(), async (url, options) => {
    assert.equal(url, source);
    assert.equal(options.redirect, "error");
    return serve(page("MX Keys S", "2년 제한 하드웨어 보증"));
  });
  const body = await result.json();
  assert.equal(result.status, 200);
  assert.equal(body.status, "ok");
  assert.equal(body.years, 2);
  assert.equal(body.source, source);
  assert.ok(Number.isFinite(Date.parse(body.checkedAt)));
});

test("unrecognized models make no outbound request", async () => {
  let count = 0;
  const result = await lookupWarranty(
    request("로지텍 MX Keys S 키스킨"),
    () => {
      count++;
    },
  );
  assert.deepEqual(await result.json(), { status: "unsupported" });
  assert.equal(count, 0);
});

test("failed fetches or changed, ambiguous, or mismatched pages report unavailability", async () => {
  for (const response of [
    () => {
      throw Error("timeout");
    },
    () => serve(page("MX Keys Mini")),
    () => serve(page("MX Keys S", "국가별 조건")),
    () => serve(page("MX Keys S", "1년 제한 하드웨어 보증", source + "-mini")),
    () =>
      serve(
        page() + 'specsAndRequirements:{warranty:"2년 제한 하드웨어 보증"}',
      ),
  ]) {
    const result = await lookupWarranty(request(), response);
    assert.equal(result.status, 503);
    assert.deepEqual(await result.json(), { status: "unavailable" });
  }
});
