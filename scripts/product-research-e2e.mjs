import assert from "node:assert/strict";
import { launchBrowser, waitForPanelClose } from "./browser-runtime.mjs";

const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const browser = await launchBrowser();
const context = await browser.newContext({
  viewport: { width: 360, height: 800 },
  locale: "ko-KR",
});
const page = await context.newPage();
const btn = (name) => page.getByRole("button", { name, exact: true });
const field = (name) => page.getByRole("textbox", { name, exact: true });
const model = "MX Keys S";
const name = "로지텍 MX Keys S 키보드";
const secretStore = "QA-PRIVATE-STORE";
const secretSerial = "QA-PRIVATE-SERIAL";
const secretOrder = "QA-PRIVATE-ORDER";
const source = "https://www.logitech.com/ko-kr/shop/p/mx-keys-s";
const checkedAt = "2026-12-02T00:00:00.000Z";
const marketQueries = [];
const policyQueries = [];
const shopRequests = [];
const pageErrors = [];
let marketUnavailable = false;
let primaryDisconnected = false;
let policyYears = 3; // Different from the packaged 1-year baseline so the refresh is observable.
const offers = {
  used: "QA 중고 MX Keys S 본체",
  parts: "QA MX Keys S 키캡",
  alternatives: "QA 텐키리스 대체 키보드",
};

function productQuery(request) {
  const url = new URL(request.url());
  return Object.fromEntries(url.searchParams);
}

async function waitForSavedWarranty(expiry, state) {
  await page.waitForFunction(
    async ({ productName, expiry, state }) => {
      const db = await new Promise((resolve, reject) => {
        const opening = indexedDB.open("carefolio-v1", 1);
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
      });
      try {
        const data = await new Promise((resolve, reject) => {
          const reading = db
            .transaction("records")
            .objectStore("records")
            .get("app");
          reading.onsuccess = () => resolve(reading.result);
          reading.onerror = () => reject(reading.error);
        });
        const warranty = data?.devices
          .find((d) => d.name === productName)
          ?.warranty.find((w) => w.item === "본체");
        return warranty?.expiry === expiry && warranty.state === state;
      } finally {
        db.close();
      }
    },
    { productName: name, expiry, state },
  );
}

try {
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await context.route(
    "**/.netlify/functions/market-lookup?**",
    async (route) => {
      const query = productQuery(route.request());
      marketQueries.push(query);
      if (primaryDisconnected) {
        const fallback = query.kind === "used";
        await route.fulfill({
          status: fallback ? 200 : 503,
          json: fallback
            ? { status: "ok", offers: [], fetchedAt: checkedAt, provider: "era", primaryStatus: "unconfigured" }
            : { status: "unconfigured", offers: [], fetchedAt: null },
        });
        return;
      }
      await route.fulfill({
        status: marketUnavailable ? 502 : 200,
        json: marketUnavailable
          ? { status: "unavailable", offers: [], fetchedAt: null }
          : {
              status: "ok",
              fetchedAt: checkedAt,
              offers: [
                {
                  title: offers[query.kind],
                  price: 80,
                  currency: "USD",
                  source: "eBay 미국",
                  url: "https://www.ebay.com/itm/123456789012",
                },
              ],
            },
      });
    },
  );
  await context.route(
    "**/.netlify/functions/warranty-policy?**",
    async (route) => {
      policyQueries.push(productQuery(route.request()));
      await route.fulfill({
        json: { status: "ok", source, years: policyYears, checkedAt },
      });
    },
  );
  await context.route(
    "https://attackshark.kr/api/**/graphql.json",
    async (route) => {
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "content-type",
      };
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      shopRequests.push(route.request().postData());
      await route.fulfill({
        headers,
        json: {
          data: {
            p0: {
              handle: "attack-shark-x87-tri-mode-gasket-mechanical-keyboard",
              title: "QA 공식 스토어 대체 키보드",
              variants: {
                nodes: [
                  {
                    title: "그레이",
                    availableForSale: true,
                    price: { amount: "79000", currencyCode: "KRW" },
                  },
                ],
              },
            },
          },
        },
      });
    },
  );
  await page.goto(origin);
  await btn("새 기기 등록하기").click();
  await btn("온라인 영수증 텍스트").click();
  await field("온라인 영수증 내용").fill(
    [
      "구매처: " + secretStore,
      "상품명: " + name,
      "구매일: 2025-10-01",
      "결제 금액: 150000원",
      "일련번호: " + secretSerial,
      "주문번호: " + secretOrder,
    ].join("\n"),
  );
  await btn("정보 가져오고 확인하기").click();
  await btn("기기 등록하기").click();
  await waitForPanelClose(page);

  // Wait for the record to be committed. No product information tab is opened during this wait.
  await waitForSavedWarranty("2028-10-01", "estimated");
  assert.deepEqual(
    [...new Set(marketQueries.map((q) => q.kind))].sort(),
    Object.keys(offers).sort(),
  );
  for (const q of marketQueries)
    assert.deepEqual(q, {
      model,
      brand: "Logitech",
      category: "keyboard",
      kind: q.kind,
    });
  assert.ok(policyQueries.length);
  for (const q of policyQueries)
    assert.deepEqual(q, { model, brand: "Logitech", category: "keyboard" });
  assert.ok(shopRequests.length);
  const outgoing = JSON.stringify({
    marketQueries,
    policyQueries,
    shopRequests,
  });
  for (const privateValue of [
    name,
    secretStore,
    secretSerial,
    secretOrder,
    "2025-10-01",
    "150000",
  ])
    assert.ok(
      !outgoing.includes(privateValue),
      "personal evidence must stay out of provider queries",
    );
  console.log(
    "PASS receipt product name alone starts model-based lookup; fresh policy saved without sending personal evidence",
  );

  await btn(name + " 상세 보기").click();
  await btn("만료일 수정").click();
  await field("본체 보증 시작일").fill("2025-10-01");
  await field("본체 보증 만료일").fill("2032-10-01");
  await btn("제조사에서 직접 확인").click();
  await btn("만료일 저장").click();
  await field("본체 보증 만료일").waitFor({ state: "hidden" });
  await btn("제품 정보 조회").click();
  await btn("중고가 알아보기").click();
  await page.getByRole("link", { name: offers.used, exact: true }).waitFor();
  await btn("부품 가격 알아보기").click();
  await page.getByRole("link", { name: offers.parts, exact: true }).waitFor();
  await btn("유사 제품 추천").click();
  await page
    .getByRole("link", { name: offers.alternatives, exact: true })
    .waitFor();
  await page
    .getByRole("link", { name: "QA 공식 스토어 대체 키보드", exact: true })
    .waitFor();
  await btn("A/S 알아보기").click();
  await page
    .getByRole("link", { name: "로지텍 A/S 센터 위치·이용 안내", exact: true })
    .waitFor();
  await page
    .getByText("직접 확인한 보증 만료일 2032-10-01", { exact: true })
    .waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  console.log(
    "PASS keyboard used prices, part prices, recommendations and A/S sections can be reached at 360 px",
  );

  marketUnavailable = true;
  policyYears = 4;
  const failedMarket = page.waitForResponse(
    (res) => res.url().includes("market-lookup?") && res.status() === 502,
  );
  const freshPolicy = page.waitForResponse(
    (res) => res.url().includes("warranty-policy?") && res.ok(),
  );
  await btn("가격·보증 다시 조회").click();
  await Promise.all([failedMarket, freshPolicy]);
  await btn("중고가 알아보기").click();
  await page.getByRole("link", { name: offers.used, exact: true }).waitFor();
  await page
    .getByText("해외 판매처 가격을 이번에 갱신하지 못했어요.", { exact: true })
    .waitFor();
  await btn("가격·보증 다시 조회").waitFor();
  await waitForSavedWarranty("2032-10-01", "confirmed");
  assert.deepEqual(pageErrors, []);
  console.log(
    "PASS provider failure retains past offer; manual warranty confirmation survives new policy",
  );
  primaryDisconnected = true;
  await btn("가격·보증 다시 조회").click();
  await page.getByText("ERA 캐나다에서 조건에 맞는 매물을 찾지 못했어요.", { exact: true }).waitFor();
  await page.getByText("추가 공급처 eBay는 연결되지 않았어요.", { exact: true }).waitFor();
  await page.getByText(/^해외 조회 시각/).waitFor();
  await btn("부품 가격 알아보기").click();
  await page.getByText(/^해외 가격 공급처가 연결되지 않았어요/).waitFor();
  await page.getByRole("link", { name: "네이버에서 모델명으로 부품 검색", exact: true }).waitFor();
  await btn("유사 제품 추천").click();
  await page.getByRole("link", { name: "네이버에서 대체 제품 검색", exact: true }).waitFor();
  assert.deepEqual(pageErrors, []);
  console.log("PASS a successful empty secondary lookup is distinguished from an unconfigured provider, with lookup time and domestic sources");
} finally {
  await context.close();
  await browser.close();
}
