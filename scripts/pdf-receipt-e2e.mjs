import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { launchBrowser } from "./browser-runtime.mjs";

const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const browser = await launchBrowser();
const button = (p, name) =>
  p.getByRole("button", { name, exact: true }).first();
const field = (p, name) => p.getByRole("textbox", { name, exact: true });
const filename = "sample-receipt.pdf";
const product = "샘플 테스트 키보드 USB 모델";
async function attach(p, label, file) {
  const chosen = p.waitForEvent("filechooser");
  await button(p, label).click();
  await (await chosen).setFiles(file);
}
async function download(p, label) {
  const pending = p.waitForEvent("download");
  await button(p, label).click();
  const item = await pending;
  return {
    name: item.suggestedFilename(),
    bytes: await readFile(await item.path()),
  };
}
async function receiptTab(p) {
  await button(p, product + " 상세 보기").click();
  await button(p, "구매 영수증").click();
  await p.getByText(filename, { exact: true }).first().waitFor();
}
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  const page = await context.newPage();
  // Generate a searchable PDF without embedding real purchase information.
  await page.setContent(
    '<html lang="ko"><meta charset="utf-8"><body style="font:20px sans-serif"><p>구매영수증</p><p>주문 날짜 2025.06.11</p><p>상품명 샘플 테스트 키보드<br>USB 모델</p><p>회사명 NAVER FINANCIAL</p><p>합계 52,000원</p></body></html>',
  );
  const pdf = await page.pdf();
  await page.setContent(
    '<html lang="ko"><meta charset="utf-8"><body><p>상품명: 가상 작곡 소프트웨어 라이선스</p><p>구매일: 2025.06.11</p><p>합계: 52,000원</p></body></html>',
  );
  const digital = await page.pdf();
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await button(page, "새 기기 등록하기").click();
  await attach(page, "영수증 파일 선택", {
    name: filename,
    mimeType: "application/pdf",
    buffer: Buffer.from("not a PDF"),
  });
  await page.getByRole("alert").filter({ hasText: "PDF 파일" }).waitFor();
  assert.equal(await button(page, "PDF에서 정보 읽기").count(), 0);
  console.log(
    "PASS non-PDF bytes with a PDF extension are rejected before reading",
  );
  await attach(page, "영수증 파일 선택", {
    name: "purchase.pdf",
    mimeType: "application/pdf",
    buffer: digital,
  });
  await button(page, "PDF를 보관하고 직접 입력").click();
  await page.getByRole("alert").filter({ hasText: "소프트웨어" }).waitFor();
  assert.equal(
    await button(page, "PDF를 보관하고 직접 입력").isEnabled(),
    false,
  );
  assert.equal(await field(page, "내 기기 이름").count(), 0);
  console.log(
    "PASS skipping field extraction cannot attach a software purchase as device evidence",
  );
  await attach(page, "다른 파일 선택", {
    name: filename,
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await button(page, "PDF에서 정보 읽기").click();
  await field(page, "구매 금액 (원)").waitFor({ timeout: 90000 });
  assert.equal(await field(page, "내 기기 이름").inputValue(), product);
  assert.equal(await field(page, "모델명·모델번호").count(), 0);
  assert.equal(await field(page, "구매일").inputValue(), "2025-06-11");
  assert.equal(await field(page, "구매 금액 (원)").inputValue(), "52000");
  await button(page, "모델명·모델번호 추가 (선택)").click();
  await field(page, "모델명·모델번호").fill("QA-USB");
  await button(page, "기기 등록하기").click();
  await button(page, product + " 상세 보기").waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await receiptTab(page);
  const original = await download(page, "원본 내보내기");
  assert.equal(original.name, filename);
  assert.deepEqual(original.bytes, pdf);
  console.log(
    "PASS searchable multiline PDF imports and retains the exact original after reload",
  );
  await button(page, "닫기").click();
  await button(page, "설정").click();
  const backup = await download(page, "백업 파일 내보내기");
  const second = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  const restored = await second.newPage();
  await restored.goto(origin, { waitUntil: "domcontentloaded" });
  await button(restored, "설정").click();
  await attach(restored, "백업 파일 가져오기", {
    name: "test.json",
    mimeType: "application/json",
    buffer: backup.bytes,
  });
  await button(restored, "복원하기").click();
  await button(restored, "복원하기").waitFor({ state: "hidden" });
  await restored.reload({ waitUntil: "domcontentloaded" });
  await receiptTab(restored);
  assert.deepEqual((await download(restored, "원본 내보내기")).bytes, pdf);
  console.log(
    "PASS another browser restores and exports the original PDF bytes",
  );
} finally {
  await browser.close();
}
