import { launchBrowser, waitForPanelClose } from "./browser-runtime.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

// Synthetic purchase evidence exercises candidate review and local storage.
const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const checks = [];
const errors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
const identity =
  "상품명: 구매 근거 검사 기기\n모델명: Galaxy Tab S10\n구매처: 합성 검사 매장";

async function stored(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("carefolio-v1", 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const read = db
            .transaction("records")
            .objectStore("records")
            .get("app");
          read.onsuccess = () => {
            db.close();
            resolve(read.result);
          };
          read.onerror = () => {
            db.close();
            reject(read.error);
          };
        };
      }),
  );
}
async function check(name, action) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(origin);
    await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
    await action(page);
    checks.push(name);
    console.log("PASS", name);
  } finally {
    await context.close();
  }
}
async function review(page, text) {
  await button(page, "기기 등록").first().click();
  await button(page, "온라인 영수증 텍스트").click();
  await field(page, "온라인 영수증 내용").fill(text);
  await button(page, "정보 가져오고 확인하기").click();
}
async function waitForRegisteredDevice(page, name) {
  await button(page, name + " 상세 보기").waitFor();
  await waitForPanelClose(page);
}

try {
  await check(
    "a paper photo can be archived without OCR or a device and annotated after reload",
    async (page) => {
      const before = await stored(page);
      const name = "매장 영수증.png";
      const image = await page.evaluate(() =>
        document.createElement("canvas").toDataURL("image/png"),
      );
      const original = Buffer.from(image.split(",")[1], "base64");
      const ocrRequests = [];
      page.context().on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/ocr/"))
          ocrRequests.push(request.url());
      });
      await button(page, "새 기기 등록하기").click();
      const choosing = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: /영수증 파일 선택/ }).click();
      await (
        await choosing
      ).setFiles({ name, mimeType: "image/png", buffer: original });
      await button(page, "사진만 보관").click();
      const archived = button(page, name + " 사진 보기");
      await archived.waitFor();
      await page.reload();
      await button(page, "영수증 보관함").click();
      await archived.click();
      const download = page.waitForEvent("download");
      await button(page, "원본 내보내기").click();
      assert.deepEqual(await readFile(await (await download).path()), original);
      await button(page, "사진 정보 수정").click();
      await field(page, "제품명").fill("가상 케이블");
      await button(page, "사진 정보 저장").click();
      await button(page, "사진 정보 수정").waitFor();
      const after = await stored(page);
      assert.deepEqual(after.devices, before.devices);
      assert.equal(after.receiptPhotos.length, 1);
      assert.equal(after.receiptPhotos[0].productName, "가상 케이블");
      assert.deepEqual(ocrRequests, []);
    },
  );
  await check(
    "an invalid explicit purchase date never borrows a manufacture date or saves without review",
    async (page) => {
      const before = await stored(page);
      await review(
        page,
        `${identity}\n구매일: 2026.02.31\n제조일: 2026.01.01\n결제 금액: 500,000원`,
      );
      assert.equal(await field(page, "구매일").inputValue(), "");
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "500000");
      await button(page, "기기 등록하기").click();
      assert.equal(await field(page, "구매일").isVisible(), true);
      assert.deepEqual(await stored(page), before);
      await field(page, "구매일").fill("2026-02-28");
      await button(page, "기기 등록하기").click();
      await waitForRegisteredDevice(page, "구매 근거 검사 기기");
      const saved = (await stored(page)).devices.find(
        (item) => item.name === "구매 근거 검사 기기",
      );
      assert.equal(saved.purchaseDate, "2026-02-28");
    },
  );
  await check(
    "a foreign currency header leaves the won amount empty until the user explicitly marks it unknown",
    async (page) => {
      const before = await stored(page);
      await review(
        page,
        `${identity}\n구매일: 2026.10.01\nCurrency: USD\nAmount Paid: 900`,
      );
      assert.equal(await field(page, "구매일").inputValue(), "2026-10-01");
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "");
      await button(page, "기기 등록하기").click();
      assert.deepEqual(await stored(page), before);
      await button(page, "구매 금액 모름").click();
      await button(page, "기기 등록하기").click();
      await waitForRegisteredDevice(page, "구매 근거 검사 기기");
      const saved = (await stored(page)).devices.find(
        (item) => item.name === "구매 근거 검사 기기",
      );
      assert.equal(saved.purchasePriceUnknown, true);
      assert.equal(saved.price, 0);
    },
  );
  await check(
    "a known model with a conflicting selected manufacturer persists only a needs-check warranty",
    async (page) => {
      await review(
        page,
        `${identity}\n구매일: 2026.10.01\n결제 금액: 500,000원`,
      );
      await button(page, "Apple").click();
      await button(page, "태블릿").click();
      await button(page, "기기 등록하기").click();
      await waitForRegisteredDevice(page, "구매 근거 검사 기기");
      await page.reload();
      await page
        .getByText("내 기기를 위한 작은 습관", { exact: true })
        .waitFor();
      const saved = (await stored(page)).devices.find(
        (item) => item.name === "구매 근거 검사 기기",
      );
      assert.equal(saved.brand, "Apple");
      assert.equal(saved.category, "tablet");
      assert.ok(saved.warranty.length > 0);
      assert.ok(
        saved.warranty.every(
          (item) => item.state === "needs-check" && !item.expiry,
        ),
      );
      await button(page, "구매 근거 검사 기기 상세 보기").click();
      await page.getByText("보증 확인이 필요해요", { exact: true }).waitFor();
    },
  );
  await check(
    "a coupon deadline never fills a purchase date or produces a warranty expiry after registration",
    async (page) => {
      await review(
        page,
        "상품명: QA iPhone 15 Pro\n모델명: iPhone 15 Pro\n쿠폰 사용기한: 2025-10-31\n결제 금액: 170000원",
      );
      assert.equal(await field(page, "구매일").inputValue(), "");
      await button(page, "구매일 모름").click();
      await button(page, "기기 등록하기").click();
      await waitForRegisteredDevice(page, "QA iPhone 15 Pro");
      await page.reload();
      await button(page, "QA iPhone 15 Pro 상세 보기").click();
      const detail = page.getByRole("dialog", {
        name: "QA iPhone 15 Pro",
        exact: true,
      });
      await detail.getByText("알 수 없음", { exact: true }).waitFor();
      await detail.getByText("보증 확인이 필요해요", { exact: true }).waitFor();
      assert.equal(await detail.getByText(/예상 만료일/).count(), 0);
    },
  );
  await check(
    "an unsupported manufacturer stays Other and does not link to an unrelated service center after reload",
    async (page) => {
      await review(
        page,
        "제조사: Elgato\n상품명: Elgato Stream Deck MK.2\n모델명: Stream Deck MK.2\n구매일: 2025-10-11\n결제 금액: 170000원",
      );
      assert.equal(
        await button(page, "LG").getAttribute("aria-pressed"),
        "false",
      );
      await button(page, "기기 등록하기").click();
      await waitForRegisteredDevice(page, "Elgato Stream Deck MK.2");
      await page.reload();
      await button(page, "Elgato Stream Deck MK.2 상세 보기").click();
      const saved = (await stored(page)).devices.find(
        (item) => item.name === "Elgato Stream Deck MK.2",
      );
      assert.equal(saved.brand, "기타");
      assert.equal(
        await page.getByRole("dialog").getByRole("link", {
          name: /센터|제조사 A\/S 문의 안내|고객지원 문의|제품 지원 안내/,
        }).count(), 0,
      );
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/evidence-verification.json",
    JSON.stringify(
      {
        checks,
        errors,
        fixtures: "synthetic text and generated PNG",
        imageOcrExecuted: false,
        checkedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
