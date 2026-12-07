import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { launchBrowser, waitForPanelClose } from "./browser-runtime.mjs";

const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const real = process.env.CAREFOLIO_REAL_PROVIDERS === "1";
const desktop = process.env.CAREFOLIO_VIEWPORT === "desktop";
const paperFixture = process.env.CAREFOLIO_PAPER_FIXTURE;
const browser = await launchBrowser();
const viewport = desktop ? {width:1440,height:900} : {width:390,height:844};
const context = await browser.newContext({viewport,locale:"ko-KR",timezoneId:"Asia/Seoul"});
const page = await context.newPage();
const checks = [];
const errors = [];
const providerResponses = [];
const searchDestinations = [];
const name = "가상 QA 키보드";
const button = name => page.getByRole("button", {name,exact:true});
const field = name => page.getByRole("textbox", {name,exact:true});
const text = name => page.getByText(name,{exact:true});
const amount = async name => (await field(name).inputValue()).replaceAll(",", "");
const check = name => { checks.push(name); console.log("PASS", name); };
page.on("pageerror", error => errors.push(error.message));
page.on("response", response => {
  const url = new URL(response.url());
  if (url.pathname.startsWith("/.netlify/functions/")) providerResponses.push({function:url.pathname.split("/").pop(),kind:url.searchParams.get("kind"),http:response.status()});
});
if (!real) {
  await context.route("**/.netlify/functions/**", route => route.fulfill({status:503,json:{status:"unconfigured",offers:[]}}));
  await context.route("https://search.naver.com/**", route => route.fulfill({body:"Synthetic navigation check",contentType:"text/plain"}));
}
async function checkSearch(label, expected) {
  const link = page.getByRole("link",{name:label,exact:true});
  await link.waitFor();
  const popupWaiting = page.waitForEvent("popup",{timeout:15000});
  const requestWaiting = context.waitForEvent("request",{predicate:r => r.url().startsWith("https://search.naver.com/search.naver?"),timeout:15000});
  await link.click();
  const [popup,request] = await Promise.all([popupWaiting,requestWaiting]);
  const query = new URL(request.url()).searchParams.get("query");
  assert.ok(query?.includes("Logitech MX Keys S") && query.includes("키보드") && query.includes(expected), query);
  searchDestinations.push({label,query});
  await popup.close();
}
try {
  assert.equal((await page.goto(origin)).status(), 200);
  await button("새 기기 등록하기").click();
  await button("온라인 영수증 텍스트").click();
  await field("온라인 영수증 내용").fill(`상품명: ${name}\n모델번호\nMX Keys S\n구매일: 2026-01-15\n제조사: 로지텍\n결제 금액: 100000원`);
  await button("정보 가져오고 확인하기").click();
  assert.equal(await field("모델명·모델번호").inputValue(), "MX Keys S");
  await button("기기 등록하기").click();
  await waitForPanelClose(page);
  check("split explicit model field restored before registration");

  await button(name + " 상세 보기").click();
  await button("상태·판매 준비").click();
  await button("양호").click();
  await button("일부 기능 이상").click();
  await field("하자 상세 (선택)").fill("가상 스위치 불량");
  await field("확인한 수리 견적 (원, 선택)").fill("30000");
  await button("기기 상태·판매 준비 저장").click();
  await button("중고 판매가 추천 보기").click();
  await text("추천 판매가 산정 보류").waitFor();
  await checkSearch("네이버에서 같은 모델의 국내 중고 가격 검색","중고 거래 가격");
  for (const [tab,label,expected] of [["부품 가격 알아보기","네이버에서 모델명으로 부품 검색","호환 교체 부품 가격"],["유사 제품 추천","네이버에서 대체 제품 검색","동급 대체 제품 비교"]]) {
    await button(tab).click();
    await checkSearch(label,expected);
  }
  check("all three price/recommendation search links open model-specific queries");

  await button("기기 · 보증 정보").click();
  await page.getByRole("dialog").last().getByRole("button",{name:"수리·교체 비교",exact:true}).click();
  await waitForPanelClose(page);
  await button("거래 완료가격").click();
  await button("정상 작동 확인").click();
  await field("참고가격 (원)").fill("100000");
  await field("가격 출처 이름").fill("가상 비교자료");
  await field("가격 출처 URL").fill("https://market.example.com/qa/fallback-clean");
  await page.getByRole("switch",{name:"가격 출처와 확인일 확인",exact:true}).check();
  await button("참고가격 저장").click();
  await page.waitForFunction(() => document.querySelector('[aria-label="참고가격 (원)"]')?.value === "");
  await page.goto(origin);
  await button(name + " 상세 보기").click();
  await button("상태·판매 준비").click();
  await button("중고 판매가 추천 보기").click();
  await button("100,000원 참고가격 적용").click();
  await text("추천 판매가 70,000원").waitFor();
  check("one user-selected stored reference and repair quote yield a 70,000 KRW reference estimate");
  await page.goto(origin);
  await button(name + " 상세 보기").click();
  await button("상태·판매 준비").click();
  await button("중고 판매가 추천 보기").click();
  await text("추천 판매가 70,000원").waitFor();
  await button("기기 · 보증 정보").click();
  await page.getByRole("dialog").last().getByRole("button",{name:"수리·교체 비교",exact:true}).click();
  await waitForPanelClose(page);
  await button("판매 하자 수리 견적 30,000원 가져오기").click();
  await button("추천 판매가 70,000원 가져오기").click();
  assert.equal(await amount("확인한 수리비 (원)"), "30000");
  assert.equal(await amount("현재 기기 예상 판매가 (원)"), "70000");
  await field("교체 제품 가격 (원)").fill("150000");
  await button("비용 비교하기").click();
  await text("수리 비용이 더 낮아요").waitFor();
  check("reopened selected data transfers into editable repair/replacement comparison");
  if (paperFixture) {
    // Existing synthetic photo, manually checked product name/date. The policy
    // is tested separately from the accuracy of the OCR on that image.
    const bytes = await readFile(paperFixture);
    await page.goto(origin);
    await button("새 기기 등록하기").click();
    const [picker] = await Promise.all([page.waitForEvent("filechooser"),button("영수증 파일 선택").click()]);
    await picker.setFiles({name:"synthetic-policy.jpg",mimeType:"image/jpeg",buffer:bytes});
    await button("제품명·구매일 읽기").click();
    await field("구매일").waitFor({timeout:180000});
    await field("제품명").fill("로지텍 MX Keys S 무선 키보드");
    await field("구매일").fill("2026-01-15");
    await field("보증 기간 (개월)").fill("");
    await button("사진 정보 저장").click();
    await button("로지텍 MX Keys S 무선 키보드 사진 보기").waitFor();
    await page.reload();
    await button("영수증").click();
    await button("로지텍 MX Keys S 무선 키보드 사진 보기").click();
    await text("국내 신품 기준 예상 보증 만료일 2027-01-15").waitFor();
    const [download] = await Promise.all([page.waitForEvent("download"),button("원본 내보내기").click()]);
    assert.equal(createHash("sha256").update(await readFile(await download.path())).digest("hex"),createHash("sha256").update(bytes).digest("hex"));
    check("corrected paper photo has known Logitech warranty estimate and unchanged original after reopening");
  }
  assert.deepEqual(errors,[]);
} finally {
  const dir = process.env.CAREFOLIO_QA_OUTPUT ?? "qa/fallback-improvements-20261207";
  await mkdir(dir,{recursive:true});
  await writeFile(path.join(dir,"browser.json"),JSON.stringify({origin,viewport,checks,errors,searchDestinations,providerResponses,marketFixture:real?"no network substitutions; synthetic user-confirmed reference":"503; synthetic user-confirmed reference, no actual market data"},null,2));
  await context.close();
  await browser.close();
}
