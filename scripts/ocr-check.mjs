import { launchBrowser } from "./browser-runtime.mjs";
import { writeFile } from "node:fs/promises";
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 900, height: 850 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(process.env.CAREFOLIO_TEST_URL ?? "http://localhost:8081");
await page.getByText("내 기기를 위한 작은 습관").waitFor();
await page.evaluate(() => document.fonts.ready);
const fixture = await browser.newPage({
  viewport: { width: 1000, height: 700 },
});
await fixture.setContent(
  '<html><body style="margin:0;background:white;font:32px sans-serif;color:#111;padding:50px"><h2>온라인 구매 영수증</h2><p>구매처: Samsung Store</p><p>상품명: Galaxy Book Test OCR</p><p>구매일: 2026.09.15</p><p>결제 금액: 1,250,000원</p></body></html>',
);
const image = await fixture.screenshot();
await writeFile("qa/receipt-fixture.png", image);
await fixture.close();
await page
  .getByRole("button", { name: "새 기기 등록하기", exact: true })
  .click();
const choosing = page.waitForEvent("filechooser");
await page
  .getByRole("button", {
    name: "영수증 파일 선택",
    exact: true,
  })
  .click();
await (
  await choosing
).setFiles({ name: "test-receipt.png", mimeType: "image/png", buffer: image });
await page
  .getByRole("button", { name: "제품명·구매일 읽기", exact: true })
  .click();
await page
  .getByRole("textbox", { name: "구매일", exact: true })
  .waitFor({ timeout: 90000 });
console.log("OCR UI", await page.locator("body").innerText());
console.log(
  "DATE",
  await page.getByRole("textbox", { name: "구매일", exact: true }).inputValue(),
);
console.log("ERRORS", errors);
await page.screenshot({ path: "qa/ocr-review.png" });
await browser.close();
