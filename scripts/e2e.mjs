import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await launchBrowser();
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
const requests = [];
const checks = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => requests.push(r.url()));
async function check(name, action) {
  await action();
  checks.push(name);
  console.log("PASS", name);
}
const button = (name) =>
  page.getByRole("button", {
    name: name === "내 기기" ? /^내 기기(?: \d+)?$/ : name,
    exact: name !== "내 기기",
  });
await page.goto(process.env.CAREFOLIO_TEST_URL ?? "http://localhost:8081");
await page.getByText("내 기기를 위한 작은 습관").waitFor();
await check("online receipt parses and device registers", async () => {
  await button("새 기기 등록하기").click();
  await button("온라인 영수증 텍스트").click();
  await page
    .getByRole("textbox", { name: "온라인 영수증 내용", exact: true })
    .fill(
      "구매처: 테스트 삼성닷컴\n상품명: Galaxy Tab S10 Test\n모델명: Galaxy Tab S10 Test\n구매일: 2026.09.15\n결제 금액: 890,000원",
    );
  await button("정보 가져오고 확인하기").click();
  assert.equal(
    await page
      .getByRole("textbox", { name: "구매일", exact: true })
      .inputValue(),
    "2026-09-15",
  );
  assert.equal(
    await page
      .getByRole("textbox", { name: "구매 금액 (원)", exact: true })
      .inputValue(),
    "890000",
  );
  await button("기기 등록하기").click();
  await page.getByText("새 기기를 등록했어요.", { exact: true }).waitFor();
});
await check("registered device persists after reload", async () => {
  await page.reload();
  await page
    .getByRole("button", { name: "Galaxy Tab S10 Test 상세 보기" })
    .waitFor();
});
await check("manufacturer expiry updates and survives reload", async () => {
  await page
    .getByRole("button", { name: "Galaxy Tab S10 Test 상세 보기" })
    .click();
  await button("만료일 수정").click();
  await page
    .getByRole("textbox", { name: "본체 보증 만료일" })
    .fill("2028-09-20");
  await button("만료일 저장").click();
  await page.getByText("2028.09.20", { exact: true }).first().waitFor();
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await page.reload();
  await page
    .getByRole("button", { name: "Galaxy Tab S10 Test 상세 보기" })
    .click();
  await page.getByText("2028.09.20", { exact: true }).first().waitFor();
});
await check("repair history and later repair warranty persist", async () => {
  await button("수리 기록").click();
  await button("수리 기록 추가").click();
  await page
    .getByRole("textbox", { name: "수리 날짜", exact: true })
    .fill("2026-10-01");
  await page
    .getByRole("textbox", { name: "수리 비용 (원)", exact: true })
    .fill("125000");
  await page
    .getByRole("textbox", { name: "교체 부품 · 증상" })
    .fill("배터리 교체");
  await page
    .getByRole("textbox", { name: "수리 후 보증 만료일 (선택)" })
    .fill("2027-10-01");
  await button("수리 기록 저장").click();
  await page.getByText("125,000원", { exact: true }).waitFor();
  await page
    .getByText("수리 후 보증 2027.10.01까지 · 직접 입력", { exact: true })
    .waitFor();
  await button("닫기").click();
});
await check("cost comparison deducts resale value", async () => {
  await button("수리·교체 비교").click();
  await page
    .getByRole("textbox", { name: "확인한 수리비 (원)" })
    .fill("250000");
  await page
    .getByRole("textbox", { name: "교체 제품 가격 (원)" })
    .fill("1200000");
  await page
    .getByRole("textbox", { name: "현재 기기 예상 판매가 (원)" })
    .fill("300000");
  await button("비용 비교하기").click();
  await page.getByText("900,000원", { exact: true }).waitFor();
  await page
    .getByText("650,000원을 아낄 수 있어요.", { exact: true })
    .waitFor();
});
await check("calendar download contains valid all-day events", async () => {
  await button("보증 관리").click();
  const downloading = page.waitForEvent("download");
  await button("캘린더로 내보내기").click();
  const download = await downloading;
  const contents = await readFile(await download.path(), "utf8");
  assert.ok(contents.includes("BEGIN:VCALENDAR"));
  assert.ok(contents.includes("DTSTART;VALUE=DATE:"));
  assert.ok(contents.includes("Galaxy Tab S10 Test"));
});
let backupPath;
await check("backup exports receipt and repair records", async () => {
  await button("설정").click();
  const downloading = page.waitForEvent("download");
  await button("백업 파일 내보내기").click();
  const download = await downloading;
  backupPath = await download.path();
  const backup = JSON.parse(await readFile(backupPath, "utf8"));
  assert.equal(backup.devices.length, 5);
  const saved = backup.devices.find((x) => x.name === "Galaxy Tab S10 Test");
  assert.ok(saved.receipt.text.includes("890,000원"));
  assert.equal(saved.repairs[0].cost, 125000);
  assert.equal(saved.warranty[0].state, "confirmed");
});
await check("backup restores records after confirmed deletion", async () => {
  await button("전체 데이터 삭제").click();
  await button("확인").click();
  await page
    .getByText("모든 기기 기록을 삭제했어요.", { exact: true })
    .waitFor();
  const choosing = page.waitForEvent("filechooser");
  await button("백업 파일 가져오기").click();
  await (
    await choosing
  ).setFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: await readFile(backupPath),
  });
  await page.getByText("백업 파일로 복원할까요?", { exact: true }).waitFor();
  await button("전체 교체").click();
  await button("복원하기").click();
  await page.getByText("백업 데이터를 복원했어요.", { exact: true }).waitFor();
  await button("내 기기").click();
  await page
    .getByRole("button", { name: "Galaxy Tab S10 Test 상세 보기" })
    .waitFor();
});
await check("foreign-purchase device stays unconfirmed", async () => {
  await button("기기 등록").first().click();
  await button("직접 입력").click();
  await button("제품 정보 입력하기").click();
  await page
    .getByRole("textbox", { name: "내 기기 이름", exact: true })
    .fill("해외 구매 iPhone Test");
  await button("모델명·모델번호 추가 (선택)").click();
  await page
    .getByRole("textbox", { name: "모델명·모델번호", exact: true })
    .fill("iPhone 15 Pro");
  await page
    .getByRole("textbox", { name: "구매일", exact: true })
    .fill("2026-09-10");
  await page
    .getByRole("textbox", { name: "구매 금액 (원)", exact: true })
    .fill("990000");
  await page
    .getByRole("textbox", { name: "구매 국가", exact: true })
    .fill("미국");
  await button("기기 등록하기").click();
  await page
    .getByRole("button", { name: "해외 구매 iPhone Test 상세 보기" })
    .click();
  await page.getByText("보증 확인이 필요해요", { exact: true }).waitFor();
  await button("닫기").click();
});
await check("mobile layouts have no horizontal overflow", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await button("홈").waitFor();
  await button("홈").click();
  await page
    .getByRole("button", { name: "새 기기 등록하기", exact: true })
    .waitFor();
  await page.waitForTimeout(350);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.screenshot({ path: "qa/mobile-verified.png" });
  await button("내 기기").click();
  await page
    .getByRole("button", { name: "해외 구매 iPhone Test 상세 보기" })
    .waitFor();
  await page.waitForTimeout(200);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
});
await check("real local Korean OCR reads an image", async () => {
  const fixture = await context.newPage();
  await fixture.setViewportSize({ width: 1000, height: 700 });
  await fixture.setContent(
    '<html><body style="margin:0;background:white;font:32px sans-serif;color:#111;padding:50px"><h2>온라인 구매 영수증</h2><p>구매처: Samsung Store</p><p>상품명: Galaxy Book Test OCR</p><p>구매일: 2026.09.15</p><p>결제 금액: 1,250,000원</p></body></html>',
  );
  const image = await fixture.screenshot();
  await fixture.close();
  await page
    .getByRole("button", { name: "기기 등록", exact: true })
    .first()
    .click();
  const choosing = page.waitForEvent("filechooser");
  await button(
    "영수증 파일 선택",
  ).click();
  await (
    await choosing
  ).setFiles({
    name: "test-receipt.png",
    mimeType: "image/png",
    buffer: image,
  });
  await button("제품명·구매일 읽기").click();
  await page
    .getByRole("textbox", { name: "구매일", exact: true })
    .waitFor({ timeout: 120000 });
  assert.equal(
    await page
      .getByRole("textbox", { name: "구매일", exact: true })
      .inputValue(),
    "2026-09-15",
  );
  await button("닫기").click();
});
await check(
  "no uncaught runtime error or external receipt requests",
  async () => {
    assert.deepEqual(errors, []);
    const external = requests.filter(
      (url) =>
        !url.startsWith(
          process.env.CAREFOLIO_TEST_URL ?? "http://localhost:8081",
        ) &&
        !url.startsWith("blob:") &&
        !url.startsWith("data:"),
    );
    assert.deepEqual(external, []);
  },
);
await writeFile(
  "qa/verification.json",
  JSON.stringify(
    { checks, errors, checkedAt: new Date().toISOString() },
    null,
    2,
  ),
);
await browser.close();
