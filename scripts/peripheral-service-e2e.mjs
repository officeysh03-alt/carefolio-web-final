import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { launchBrowser } from "./browser-runtime.mjs";

const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const browser = await launchBrowser();
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
const page = await context.newPage();
const button = (name) => page.getByRole("button", { name, exact: true });
const field = (name) => page.getByRole("textbox", { name, exact: true });
const checks = [];
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await page.goto(origin);
  await button("새 기기 등록하기").click();
  await button("온라인 영수증 텍스트").click();
  await field("온라인 영수증 내용").fill(
    "구매처: 가상 상점\n상품명: 로지텍 시연 키보드\n모델명: 시연 키보드\n구매일: 2025-10-01\n결제 금액: 150000원",
  );
  await button("정보 가져오고 확인하기").click();
  await button("기기 등록하기").click();
  await button("로지텍 시연 키보드 상세 보기").click();
  await page.getByRole("dialog").getByRole("link", {
    name: "로지텍 A/S 센터 위치·이용 안내", exact: true,
  }).waitFor();
  await page
    .getByText(/확인 필요/)
    .first()
    .waitFor();
  await button("닫기").click();
  await button("수리·교체 비교").click();
  await button("로지텍 시연 키보드").click();
  await button("부품비·기술료 입력").click();
  await field("부품비 (원)").fill("39,000");
  await field("기술료·기타 비용 (원)").fill("11000");
  await field("교체 제품 가격 (원)").fill("150000");
  await field("현재 기기 예상 판매가 (원)").fill("30000");
  await button("비용 비교하기").click();
  await page.getByText("70,000원을 아낄 수 있어요.", { exact: true }).waitFor();
  await button("이 비교를 기기에 저장").click();
  await page
    .getByText("비교 결과를 기기에 저장했어요.", { exact: true })
    .waitFor();
  await page.reload();
  await button("수리·교체 비교").click();
  await button("로지텍 시연 키보드").click();
  await button("이 비교 불러오기").click();
  assert.equal(await field("부품비 (원)").inputValue(), "39000");
  assert.equal(await field("기술료·기타 비용 (원)").inputValue(), "11000");
  await page.getByText("견적 합계 50,000원", { exact: true }).waitFor();
  await field("부품비 (원)").scrollIntoViewIfNeeded();
  await mkdir("qa/final-shots", {recursive:true});
  await page.screenshot({path:"qa/final-shots/keyboard.png"});
  checks.push("keyboard registration and itemized repair quote survive reload");
  await button("설정").click();
  for (const [name, title] of [
    ["기록 보관과 문제 해결", "기록 보관과 문제 해결"],
    ["오픈소스 이용 고지", "오픈소스 고지"],
  ]) {
    const href = await page.getByRole("link", { name }).getAttribute("href");
    assert.ok(href);
    const guide = await context.newPage();
    assert.equal((await guide.goto(new URL(href, origin).href)).status(), 200);
    await guide.getByRole("heading", { name: title, exact: true }).waitFor();
    await guide.close();
  }
  checks.push("help and software notices open from settings");
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/peripheral-service-verification.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
  for (const check of checks) console.log("PASS", check);
} finally {
  await browser.close();
}
