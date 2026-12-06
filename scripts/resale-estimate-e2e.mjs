import assert from "node:assert/strict";
import { launchBrowser, waitForPanelClose } from "./browser-runtime.mjs";

const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const browser = await launchBrowser();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  locale: "ko-KR",
  timezoneId: "Asia/Seoul",
});
const page = await context.newPage();
const button = (name) => page.getByRole("button", { name, exact: true });
const field = (name) => page.getByRole("textbox", { name, exact: true });
const text = (value) => page.getByText(value, { exact: true });
const deviceName = "판매가 확인용 스마트폰";
const defectNote = "충전 단자를 움직이면 연결이 끊김 QA-PRIVATE-DEFECT";
const repairField = () => field("확인한 수리 견적 (원, 선택)");
const baselineField = () => field("직접 확인한 비교 가격 (원)");
const pageErrors = [];
const providerRequests = [];
let currencies = ["CAD", "CAD", "USD"];

async function openProfile() {
  await button(deviceName + " 상세 보기").click();
  await button("상태·판매 준비").click();
}

async function saveCondition() {
  await button("기기 상태·판매 준비 저장").click();
  await button("중고 판매가 추천 보기").click();
}

async function noEstimate() {
  await text("추천 판매가 산정 보류").waitFor();
  assert.equal(await page.getByText(/^추천 판매가 [\d,]+원$/).count(), 0);
}

async function addSales(operation, sourcePrefix) {
  await button("기기 · 보증 정보").click();
  await button("수리·교체 비교").click();
  await waitForPanelClose(page);
  for (const [i, price] of [90000, 100000, 110000].entries()) {
    await button("거래 완료가격").click();
    await button(operation).click();
    await field("참고가격 (원)").fill(String(price));
    await field("가격 출처 이름").fill(operation + " 시험 거래 " + i);
    await field("가격 출처 URL").fill("https://market.example.com/qa/" + sourcePrefix + i);
    await page.getByRole("switch", { name: "가격 출처와 확인일 확인", exact: true }).check();
    await button("참고가격 저장").click();
    await page.waitForFunction(
      () => document.querySelector('[aria-label="참고가격 (원)"]')?.value === "",
    );
  }
  await page.goto(origin);
  await openProfile();
}

try {
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => {
    if (
      request.url().includes("/.netlify/functions/") ||
      new URL(request.url()).origin !== new URL(origin).origin
    ) {
      providerRequests.push(request.url() + " " + (request.postData() || ""));
    }
  });
  // Deliberately split three listing URLs over two currencies. They must
  // neither produce a three-listing market estimate nor a KRW price.
  await context.route(
    "**/.netlify/functions/market-lookup?**",
    async (route) => {
      const kind = new URL(route.request().url()).searchParams.get("kind");
      const offers =
        kind === "used"
          ? currencies.map((currency, i) => ({
              title: "Galaxy S24 256GB 중고 " + (i + 1),
              price: 80 + i * 10,
              currency,
              source: currency === "CAD" ? "ERA 캐나다" : "eBay 미국",
              url: "https://market.example.com/mobile/s24-" + (i + 1),
            }))
          : [];
      await route.fulfill({
        json: { status: "ok", fetchedAt: new Date().toISOString(), offers },
      });
    },
  );

  await page.goto(origin);
  await button("새 기기 등록하기").click();
  await button("온라인 영수증 텍스트").click();
  await field("온라인 영수증 내용").fill(
    [
      "상품명: " + deviceName,
      "모델명: Galaxy S24",
      "구매일: 2025-10-01",
      "제조사: 삼성",
      "결제 금액: 600000원",
    ].join("\n"),
  );
  await button("정보 가져오고 확인하기").click();
  await button("기기 등록하기").click();
  await waitForPanelClose(page);
  await openProfile();
  await button("양호").click();
  await field("저장 용량 (GB, 선택)").fill("256");
  await button("확인한 하자 없음").click();
  await saveCondition();
  await page
    .getByRole("link", { name: "Galaxy S24 256GB 중고 1", exact: true })
    .waitFor();
  await noEstimate();
  console.log(
    "PASS mixed CAD and USD listings cannot establish a resale recommendation",
  );

  await baselineField().fill("100000");
  await button("비교 가격 적용").click();
  await text("추천 판매가 100,000원").waitFor();
  await button("판매 상태·하자 입력").click();
  await button("일부 기능 이상").click();
  await field("하자 상세 (선택)").fill(defectNote);
  await repairField().fill("30000");
  await saveCondition();
  await text("추천 판매가 70,000원").waitFor();
  console.log(
    "PASS a 100,000 KRW baseline and 30,000 KRW repair quote produce a 70,000 KRW asking price",
  );

  await page.goto(origin);
  await openProfile();
  await text("판매 전 하자 · 일부 기능 이상").waitFor();
  assert.equal(await field("하자 상세 (선택)").inputValue(), defectNote);
  assert.equal((await repairField().inputValue()).replaceAll(",", ""), "30000");
  await button("중고 판매가 추천 보기").click();
  await text("추천 판매가 70,000원").waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  assert.ok(providerRequests.some((request) => request.includes("kind=used")));
  assert.ok(
    providerRequests.every((request) => !request.includes("QA-PRIVATE-DEFECT")),
  );
  console.log(
    "PASS the saved defect, repair cost, and KRW comparison survive reopening without sending the diagnosis to price providers",
  );

  await button("판매 상태·하자 입력").click();
  await button("외관 하자").click();
  assert.equal(await repairField().count(), 0);
  assert.equal(await field("하자 상세 (선택)").inputValue(), defectNote);
  await button("일부 기능 이상").click();
  assert.equal(await repairField().inputValue(), "");
  await saveCondition();
  await noEstimate();
  await button("판매 상태·하자 입력").click();
  await button("정상 사용 불가").click();
  assert.equal(await repairField().count(), 0);
  await saveCondition();
  await noEstimate();
  console.log(
    "PASS a functional fault without a quote or a device that cannot be used has no numeric suggested price",
  );
  await button("판매 상태·하자 입력").click();
  await button("확인한 하자 없음").click();
  await saveCondition();
  await button("비교 가격 지우기").click();
  await noEstimate();
  currencies = ["CAD", "CAD", "CAD"];
  await button("가격·보증 다시 조회").click();
  await text("추천 판매가 90 CAD").waitFor();
  assert.equal(await page.getByText(/^추천 판매가 [\d,]+원$/).count(), 0);
  console.log(
    "PASS removing the KRW baseline permits a new foreign-only estimate of 90 CAD without currency conversion",
  );
  await button("판매 상태·하자 입력").click();
  await button("외관 하자").click();
  await saveCondition();
  await text("추천 판매가 85 CAD").waitFor();
  console.log(
    "PASS cosmetic damage uses the lower quartile of the same CAD listings",
  );
  await addSales("고장·부품용", "broken-");
  await button("일부 기능 이상").click();
  await repairField().fill("30000");
  await saveCondition();
  await noEstimate();
  console.log("PASS three faulty KRW transactions cannot establish a working-price repair baseline");
  await addSales("정상 작동 확인", "working-");
  await button("중고 판매가 추천 보기").click();
  await text("추천 판매가 70,000원").waitFor();
  await page.getByText(/최근 30일 원화 거래 완료가격/).waitFor();
  console.log(
    "PASS three user-recorded KRW sales supersede overseas listings and support a repair deduction without a manual baseline",
  );
  assert.deepEqual(pageErrors, []);
} finally {
  await context.close();
  await browser.close();
}
