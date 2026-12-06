import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const checks = [];
const errors = [];
const requests = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
const deviceName = "참고가격 브라우저 검증 기기";
const syntheticSource = "브라우저 검사 가상 자료";
let exportedBackup;

async function newSession() {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1050 },
    acceptDownloads: true,
  });
  context.on("page", (page) => {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => requests.push(request.url()));
  });
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
  return { context, page };
}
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
  await action();
  checks.push(name);
  console.log("PASS", name);
}
async function fillReference(page, price, suffix, kind = "게시가격") {
  await button(page, kind).click();
  await field(page, "참고가격 (원)").fill(String(price));
  await field(page, "가격 출처 이름").fill(`${syntheticSource} ${suffix}`);
  await field(page, "가격 출처 URL").fill(
    `https://market.example.com/synthetic/${suffix}`,
  );
}
async function saveReference(page) {
  await page
    .getByRole("switch", { name: "가격 출처와 확인일 확인", exact: true })
    .check();
  await button(page, "참고가격 저장").click();
  await page.waitForFunction(
    () => document.querySelector('[aria-label="참고가격 (원)"]')?.value === "",
  );
}
async function assertComparisonInput(page) {
  assert.equal(await field(page, "확인한 수리비 (원)").inputValue(), "230000");
  assert.equal(await field(page, "교체 제품 가격 (원)").inputValue(), "990000");
  assert.equal(
    await field(page, "현재 기기 예상 판매가 (원)").inputValue(),
    "123000",
  );
}
try {
  const { context, page } = await newSession();
  try {
    await check(
      "incomplete identity offers profile entry and no price form or statistics",
      async () => {
        await button(page, "기기 등록").first().click();
        await button(page, "직접 입력").click();
        await button(page, "제품 정보 입력하기").click();
        await field(page, "내 기기 이름").fill(deviceName);
        await button(page, "모델명·모델번호 추가 (선택)").click();
        await field(page, "모델명·모델번호").fill("Galaxy S24");
        await field(page, "구매일").fill("2026-09-10");
        await field(page, "구매 금액 (원)").fill("500000");
        await button(page, "기기 등록하기").click();
        await button(page, "기기 등록하기").waitFor({ state: "hidden" });
        await button(page, "수리·교체 비교").click();
        await button(page, deviceName).click();
        await button(page, "기기 상태 기록하기").waitFor();
        assert.equal(await field(page, "참고가격 (원)").count(), 0);
        assert.equal(await page.getByText(/중앙값/).count(), 0);
        await button(page, "기기 상태 기록하기").click();
        await button(page, "상태·판매 준비").click();
        await field(page, "저장 용량 (GB, 선택)").fill("256");
        await button(page, "양호").click();
        await button(page, "기기 상태·판매 준비 저장").click();
        await page
          .getByText("기기 상태와 판매 준비 기록을 저장했어요.", {
            exact: true,
          })
          .waitFor();
        const device = (await stored(page)).devices.find(
          (entry) => entry.name === deviceName,
        );
        assert.equal(device.profile.storageGB, 256);
        assert.equal(device.profile.grade, "good");
        await button(page, "닫기").click();
        await field(page, "참고가격 (원)").waitFor();
      },
    );
    await check(
      "manual source confirmation is required and invalid URLs preserve the draft",
      async () => {
        await field(page, "확인한 수리비 (원)").fill("230000");
        await field(page, "교체 제품 가격 (원)").fill("990000");
        await field(page, "현재 기기 예상 판매가 (원)").fill("123000");
        await fillReference(page, 400000, "listing-a");
        await button(page, "참고가격 저장").click();
        await page.getByText(/확인 표시를 켜 주세요/).waitFor();
        assert.equal((await stored(page)).referencePrices?.length ?? 0, 0);
        await field(page, "가격 출처 URL").fill("https://127.0.0.1/private");
        await page
          .getByRole("switch", { name: "가격 출처와 확인일 확인", exact: true })
          .check();
        await button(page, "참고가격 저장").click();
        await page.getByText(/공개 HTTPS 주소여야 합니다/).waitFor();
        assert.equal(await field(page, "참고가격 (원)").inputValue(), "400000");
        assert.equal(
          await field(page, "가격 출처 URL").inputValue(),
          "https://127.0.0.1/private",
        );
        assert.equal((await stored(page)).referencePrices?.length ?? 0, 0);
        await field(page, "가격 출처 URL").fill(
          "https://market.example.com/synthetic/listing-a",
        );
        await saveReference(page);
        assert.equal((await stored(page)).referencePrices.length, 1);
        assert.equal(
          await page.getByText("자료 부족", { exact: true }).count(),
          3,
        );
        await assertComparisonInput(page);
      },
    );
    await check(
      "three distinct matching URLs enable the listing range and median only",
      async () => {
        await fillReference(page, 500000, "listing-b");
        await saveReference(page);
        assert.equal(
          await page.getByText("자료 부족", { exact: true }).count(),
          3,
        );
        assert.equal(await page.getByText(/중앙값/).count(), 0);
        await fillReference(page, 600000, "listing-c");
        await saveReference(page);
        await page.getByText("중앙값 500,000원", { exact: true }).waitFor();
        await page.getByText("400,000~600,000원", { exact: true }).waitFor();
        assert.equal(
          await page.getByText("자료 부족", { exact: true }).count(),
          2,
        );
        const refs = (await stored(page)).referencePrices;
        assert.equal(refs.length, 3);
        assert.ok(
          refs.every(
            (entry) =>
              entry.model === "Galaxy S24" &&
              entry.storageGB === 256 &&
              entry.grade === "good" &&
              entry.kind === "listing" &&
              entry.sample === false,
          ),
        );
        await assertComparisonInput(page);
      },
    );
    await check(
      "different price kinds never pool or change comparison inputs",
      async () => {
        await fillReference(page, 700000, "buyback-a", "매입 제시가격");
        await saveReference(page);
        assert.equal((await stored(page)).referencePrices.length, 4);
        assert.equal(
          await page.getByText("자료 부족", { exact: true }).count(),
          2,
        );
        assert.equal(
          await page.getByText("중앙값 500,000원", { exact: true }).count(),
          1,
        );
        await assertComparisonInput(page);
        await mkdir("qa", { recursive: true });
        await page.screenshot({
          path: "qa/reference-prices-desktop.png",
          fullPage: true,
        });
      },
    );
    await check(
      "deletion waits for confirmation and dropping below three URLs hides statistics",
      async () => {
        const row = page
          .getByText("게시가격 · 400,000원", { exact: true })
          .locator("..")
          .locator("..");
        await row
          .getByRole("button", { name: "참고가격 삭제", exact: true })
          .click();
        assert.equal((await stored(page)).referencePrices.length, 4);
        await button(page, "이 참고가격 삭제").click();
        await button(page, "이 참고가격 삭제").waitFor({ state: "hidden" });
        assert.equal((await stored(page)).referencePrices.length, 3);
        assert.equal(
          await page.getByText("자료 부족", { exact: true }).count(),
          3,
        );
        assert.equal(await page.getByText(/중앙값/).count(), 0);
        await assertComparisonInput(page);
      },
    );
    await check(
      "reference records persist after reload and appear in the full backup",
      async () => {
        const before = (await stored(page)).referencePrices;
        await page.reload();
        await page
          .getByText("내 기기를 위한 작은 습관", { exact: true })
          .waitFor();
        assert.deepEqual((await stored(page)).referencePrices, before);
        await button(page, "수리·교체 비교").click();
        await button(page, deviceName).click();
        await page
          .getByText("이 기기 조건의 자료 3건", { exact: true })
          .waitFor();
        assert.equal(
          await page.getByText("자료 부족", { exact: true }).count(),
          3,
        );
        await button(page, "설정").click();
        const downloading = page.waitForEvent("download");
        await button(page, "백업 파일 내보내기").click();
        exportedBackup = await readFile(await (await downloading).path());
        assert.deepEqual(JSON.parse(exportedBackup).referencePrices, before);
      },
    );
  } finally {
    await context.close();
  }
  await check(
    "a fresh session restores reference prices and profile from backup",
    async () => {
      const { context, page } = await newSession();
      try {
        assert.equal((await stored(page)).referencePrices?.length ?? 0, 0);
        await button(page, "설정").click();
        const choosing = page.waitForEvent("filechooser");
        await button(page, "백업 파일 가져오기").click();
        await (
          await choosing
        ).setFiles({
          name: "synthetic-reference-backup.json",
          mimeType: "application/json",
          buffer: exportedBackup,
        });
        await button(page, "전체 교체").click();
        const consent = page.getByRole("switch", {
          name: "삭제·덮어쓸 기록 확인",
        });
        if (await consent.count()) await consent.click();
        await button(page, "복원하기").click();
        await page
          .getByText("백업 파일로 복원할까요?", { exact: true })
          .waitFor({ state: "hidden" });
        const restored = await stored(page);
        assert.deepEqual(
          restored.referencePrices,
          JSON.parse(exportedBackup).referencePrices,
        );
        const device = restored.devices.find(
          (entry) => entry.name === deviceName,
        );
        assert.equal(device.profile.storageGB, 256);
        assert.equal(device.profile.grade, "good");
        await button(page, "수리·교체 비교").click();
        await button(page, deviceName).click();
        await page
          .getByText("이 기기 조건의 자료 3건", { exact: true })
          .waitFor();
        assert.equal(
          await page.getByText("자료 부족", { exact: true }).count(),
          3,
        );
        assert.equal(
          await field(page, "현재 기기 예상 판매가 (원)").inputValue(),
          "",
        );
        assert.equal(await field(page, "교체 제품 가격 (원)").inputValue(), "");
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForFunction(
          () => document.documentElement.scrollWidth === window.innerWidth,
        );
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          390,
        );
        await page.screenshot({
          path: "qa/reference-prices-mobile.png",
          fullPage: true,
        });
      } finally {
        await context.close();
      }
    },
  );
  assert.deepEqual(errors, []);
  const external = requests.filter(
    (url) =>
      !url.startsWith(origin) &&
      !url.startsWith("blob:") &&
      !url.startsWith("data:"),
  );
  assert.deepEqual(external, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/reference-prices-verification.json",
    JSON.stringify(
      {
        checks,
        errors,
        externalRequests: external,
        checkedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
