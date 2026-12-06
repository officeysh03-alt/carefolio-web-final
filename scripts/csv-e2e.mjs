import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { defaultSettings, makeDemo, today } from "../src/domain.ts";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const errors = [];
const requests = [];
const checks = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
const name = "CSV 브라우저 검사 기기";
const header =
  "model,storageGB,grade,kind,price,source,sourceUrl,observedAt,sample";
const row = (suffix, price, sample = false) =>
  `Galaxy S24,256,good,listing,${price},CSV 가상 검사 자료,https://market.example.com/csv/${suffix},${today()},${sample}`;
const file = (...rows) => `${header}\r\n${rows.join("\r\n")}\r\n`;
const initialFile = file(
  row("a", 400000),
  row("b", 500000),
  row("sample", 1, true),
);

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
async function selectCSV(page, content, expectPreview = true) {
  const choosing = page.waitForEvent("filechooser");
  await button(page, "참고가격 CSV 가져오기").click();
  await (
    await choosing
  ).setFiles({
    name: "synthetic-reference-prices.csv",
    mimeType: "text/csv",
    buffer:
      typeof content === "string" ? Buffer.from(content, "utf8") : content,
  });
  if (expectPreview)
    await page.getByText("CSV 검토 결과", { exact: true }).waitFor();
}
async function applyCSV(page) {
  await page
    .getByRole("switch", { name: "CSV 출처와 확인일 확인", exact: true })
    .check();
  await button(page, "검토한 참고가격 가져오기").click();
}
async function comparison(page) {
  await button(page, "수리·교체 비교").click();
  await button(page, name).click();
  await field(page, "참고가격 (원)").waitFor();
}
async function manual(page, suffix, price) {
  await field(page, "참고가격 (원)").fill(String(price));
  await field(page, "가격 출처 이름").fill("같은 앱 수동 검사 가상 자료");
  await field(page, "가격 출처 URL").fill(
    `https://market.example.com/manual/${suffix}`,
  );
  await page
    .getByRole("switch", { name: "가격 출처와 확인일 확인", exact: true })
    .check();
  await button(page, "참고가격 저장").click();
  await page.waitForFunction(
    () => document.querySelector('[aria-label="참고가격 (원)"]')?.value === "",
  );
}
async function check(label, action) {
  await action();
  checks.push(label);
  console.log("PASS", label);
}

const context = await browser.newContext({
  viewport: { width: 1440, height: 1050 },
});
context.on("page", (page) => {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => requests.push(request.url()));
});
try {
  const page = await context.newPage();
  await page.goto(`${origin}/metadata.json`);
  const sample = makeDemo()[0];
  const data = {
    version: 1,
    settings: { ...defaultSettings },
    seeded: true,
    referencePrices: [],
    devices: [
      {
        ...sample,
        id: "csv-browser-device",
        name,
        model: "Galaxy S24",
        demo: false,
        profile: {
          storageGB: 256,
          grade: "good",
          usage: "",
          issues: "",
          inputMethod: "manual",
          preparation: [],
        },
      },
    ],
  };
  await page.evaluate(
    (value) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("carefolio-v1", 1);
        request.onupgradeneeded = () =>
          request.result.createObjectStore("records");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("records", "readwrite");
          tx.objectStore("records").put(value, "app");
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error);
          };
        };
      }),
    data,
  );
  await page.goto(origin);
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
  await comparison(page);
  await check(
    "CSV preview and cancellation never write without explicit confirmation",
    async () => {
      const before = await stored(page);
      await selectCSV(page, initialFile);
      assert.equal(
        await button(page, "검토한 참고가격 가져오기").isDisabled(),
        true,
      );
      assert.deepEqual(await stored(page), before);
      await button(page, "CSV 가져오기 취소").click();
      await page
        .getByText("CSV 검토 결과", { exact: true })
        .waitFor({ state: "hidden" });
      assert.deepEqual(await stored(page), before);
    },
  );
  await check(
    "mixed valid and invalid CSV rows block the entire import",
    async () => {
      const before = await stored(page);
      await selectCSV(page, file(row("valid", 400000), row("bad", "NaN")));
      await page.getByText(/오류가 있어 가져올 수 없어요/).waitFor();
      await page.getByText(/3행: price:/).waitFor();
      assert.equal(await button(page, "검토한 참고가격 가져오기").count(), 0);
      assert.deepEqual(await stored(page), before);
      await button(page, "CSV 가져오기 취소").click();
    },
  );
  await check(
    "confirmed CSV imports preserve sample flags but exclude samples from statistics",
    async () => {
      await selectCSV(page, initialFile);
      await page
        .getByText(/추가 예정 일반 자료 2건 · 시연용 샘플 1건/)
        .waitFor();
      await applyCSV(page);
      await page
        .getByText("CSV 검토 결과", { exact: true })
        .waitFor({ state: "hidden" });
      const records = (await stored(page)).referencePrices;
      assert.equal(records.length, 3);
      assert.equal(records.filter((item) => item.sample === true).length, 1);
      assert.equal(records.filter((item) => item.sample === false).length, 2);
      assert.equal(
        await page.getByText("자료 부족", { exact: true }).count(),
        3,
      );
      assert.equal(await page.getByText(/중앙값/).count(), 0);
    },
  );
  await check(
    "a repeated CSV is fully deduplicated without changing stored IDs",
    async () => {
      const before = await stored(page);
      await selectCSV(page, initialFile);
      await page
        .getByText(/전체 3행 · 추가 예정 0건 · 중복 제외 3건 · 오류 0건/)
        .waitFor();
      assert.equal(
        await button(page, "검토한 참고가격 가져오기").isDisabled(),
        true,
      );
      assert.deepEqual(await stored(page), before);
      await button(page, "CSV 가져오기 취소").click();
    },
  );
  await check(
    "invalid UTF-8 bytes show a file error and leave records untouched",
    async () => {
      const before = await stored(page);
      await selectCSV(page, Buffer.from([0xc3, 0x28]), false);
      await page.getByText(/UTF-8 형식의 CSV로 저장한 뒤/).waitFor();
      assert.equal(
        await page.getByText("CSV 검토 결과", { exact: true }).count(),
        0,
      );
      assert.deepEqual(await stored(page), before);
    },
  );
  await check(
    "applying a pending preview retains a manual record saved in the same app",
    async () => {
      await selectCSV(page, file(row("pending", 600000)));
      const before = await stored(page);
      await manual(page, "same-app", 700000);
      assert.equal(
        (await stored(page)).referencePrices.length,
        before.referencePrices.length + 1,
      );
      await page.getByText("CSV 검토 결과", { exact: true }).waitFor();
      await applyCSV(page);
      await page
        .getByText("CSV 검토 결과", { exact: true })
        .waitFor({ state: "hidden" });
      const records = (await stored(page)).referencePrices;
      assert.equal(records.length, before.referencePrices.length + 2);
      assert.ok(
        records.some((item) => item.sourceUrl.endsWith("/manual/same-app")),
      );
      assert.ok(
        records.some((item) => item.sourceUrl.endsWith("/csv/pending")),
      );
      await page.getByText("중앙값 550,000원", { exact: true }).waitFor();
    },
  );
  await check(
    "a stale tab keeps the winning records and CSV preview after a save conflict",
    async () => {
      const other = await context.newPage();
      try {
        await other.goto(origin);
        await other
          .getByText("내 기기를 위한 작은 습관", { exact: true })
          .waitFor();
        await comparison(other);
        await selectCSV(page, file(row("stale-pending", 800000)));
        await manual(other, "winning-tab", 900000);
        const winning = await stored(other);
        await applyCSV(page);
        await page.getByText(/다른 탭에서 기록이 변경되어/).waitFor();
        await page.getByText("CSV 검토 결과", { exact: true }).waitFor();
        assert.deepEqual(await stored(page), winning);
        assert.ok(
          winning.referencePrices.some((item) =>
            item.sourceUrl.endsWith("/manual/winning-tab"),
          ),
        );
        assert.equal(
          winning.referencePrices.some((item) =>
            item.sourceUrl.endsWith("/csv/stale-pending"),
          ),
          false,
        );
        await mkdir("qa", { recursive: true });
        await page.screenshot({
          path: "qa/csv-conflict-desktop.png",
          fullPage: true,
        });
        await page.setViewportSize({ width: 390, height: 844 });
      await button(page, "홈").waitFor();
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          390,
        );
        await page.screenshot({
          path: "qa/csv-preview-mobile.png",
          fullPage: true,
        });
        await button(page, "CSV 가져오기 취소").click();
        await page.reload();
        await page
          .getByText("내 기기를 위한 작은 습관", { exact: true })
          .waitFor();
        assert.deepEqual(await stored(page), winning);
      } finally {
        await other.close();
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
    "qa/csv-verification.json",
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
  await context.close();
  await browser.close();
}
