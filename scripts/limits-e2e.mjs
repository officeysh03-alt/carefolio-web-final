import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { defaultSettings, makeDemo, today } from "../src/domain.ts";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const checks = [];
const errors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const shell = { version: 1, settings: { ...defaultSettings }, seeded: true };

async function seed(page, data) {
  await page.goto(`${origin}/metadata.json`);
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
async function importBytes(page, buffer) {
  const choosing = page.waitForEvent("filechooser");
  await button(page, "백업 파일 가져오기").click();
  await (
    await choosing
  ).setFiles({
    name: "synthetic-overflow-backup.json",
    mimeType: "application/json",
    buffer,
  });
}
async function attemptMerge(page, incoming) {
  await button(page, "설정").click();
  await importBytes(page, Buffer.from(JSON.stringify(incoming)));
  await button(page, "복원하기").click();
}
async function check(name, action) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await action(page);
    checks.push(name);
    console.log("PASS", name);
  } finally {
    await context.close();
  }
}
async function cancelAndSaveSettings(page) {
  await button(page, "취소").click();
  await page
    .getByText("백업 파일로 복원할까요?", { exact: true })
    .waitFor({ state: "hidden" });
  await page
    .getByRole("switch", { name: "보증 만료 알림", exact: true })
    .click();
  await page.getByText("앱 내 보증 알림을 켰어요.", { exact: true }).waitFor();
  assert.equal((await stored(page)).settings.reminders, true);
  await page.reload();
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
}

try {
  await check(
    "replace preview counts removed and overwritten records and exports original data before applying",
    async (page) => {
      const devices = makeDemo().slice(0, 2);
      const original = { ...shell, devices };
      const incoming = {
        ...shell,
        devices: [{ ...devices[0], name: "복원 확인용 가상 기기" }],
      };
      await seed(page, original);
      await button(page, "설정").click();
      await importBytes(page, Buffer.from(JSON.stringify(incoming)));
      await button(page, "전체 교체").click();
      await page
        .getByText("기기 1대 삭제 · 1대 덮어쓰기", { exact: true })
        .waitFor();
      const restore = button(page, "복원하기");
      assert.equal(await restore.isDisabled(), true);
      const downloading = page.waitForEvent("download");
      await button(page, "교체 전 현재 기록 내보내기").click();
      const downloaded = JSON.parse(
        await readFile(await (await downloading).path(), "utf8"),
      );
      assert.deepEqual(downloaded.devices, devices);
      assert.equal(await restore.isDisabled(), true);
      const acknowledge = page.getByRole("switch", {
        name: "삭제·덮어쓸 기록 확인",
      });
      await acknowledge.click();
      await button(page, "기존 기록과 합치기").click();
      await button(page, "전체 교체").click();
      assert.equal(await restore.isDisabled(), true);
      assert.deepEqual((await stored(page)).devices, devices);
      await acknowledge.click();
      await restore.click();
      await page
        .getByText("백업 데이터를 복원했어요.", { exact: true })
        .waitFor();
      assert.deepEqual((await stored(page)).devices, incoming.devices);
    },
  );
  await check(
    "invalid UTF-8 inside a JSON string cannot alter stored records",
    async (page) => {
      const data = { ...shell, devices: [makeDemo()[0]] };
      await seed(page, data);
      const before = await stored(page);
      await button(page, "설정").click();
      const encoded = JSON.stringify({
        ...data,
        devices: [{ ...data.devices[0], name: "BAD_BYTE" }],
      });
      const [prefix, suffix] = encoded.split("BAD_BYTE");
      await importBytes(
        page,
        Buffer.concat([
          Buffer.from(prefix),
          Buffer.from([0xff]),
          Buffer.from(suffix),
        ]),
      );
      await page.getByText(/원본 UTF-8 JSON 백업/).waitFor();
      assert.equal(await button(page, "복원하기").count(), 0);
      assert.deepEqual(await stored(page), before);
    },
  );
  await check(
    "merging past 2000 devices leaves the exact store intact and permits a safe retry",
    async (page) => {
      const sample = makeDemo()[0];
      const data = {
        ...shell,
        devices: Array.from({ length: 2000 }, (_, index) => ({
          ...sample,
          id: `limit-current-${index}`,
          name: `한도 검사 샘플 ${index}`,
        })),
      };
      await seed(page, data);
      const before = await stored(page);
      await attemptMerge(page, {
        ...shell,
        devices: [
          { ...sample, id: "limit-new-device", name: "한도 초과 검사 샘플" },
        ],
      });
      await page.getByText(/기기는 최대 2,000대까지/).waitFor();
      assert.deepEqual(await stored(page), before);
      assert.equal((await stored(page)).devices.length, 2000);
      await cancelAndSaveSettings(page);
      const after = await stored(page);
      assert.equal(after.devices.length, 2000);
      assert.equal(
        after.devices.some((device) => device.id === "limit-new-device"),
        false,
      );
      assert.deepEqual(after.devices, before.devices);
    },
  );
  await check(
    "merging past 10000 prices preserves every record and permits a safe retry",
    async (page) => {
      const reference = {
        model: "Galaxy S24",
        storageGB: 256,
        grade: "good",
        kind: "listing",
        price: 500000,
        source: "브라우저 한도 검사 가상 자료",
        sourceUrl: "https://market.example.com/synthetic/limit",
        observedAt: today(),
      };
      const data = {
        ...shell,
        devices: [],
        referencePrices: Array.from({ length: 10000 }, (_, index) => ({
          ...reference,
          id: `limit-price-${index}`,
        })),
      };
      await seed(page, data);
      const before = await stored(page);
      await attemptMerge(page, {
        ...shell,
        devices: [],
        referencePrices: [{ ...reference, id: "limit-new-price" }],
      });
      await page.getByText(/참고가격 목록은 10,000개 이하/).waitFor();
      assert.deepEqual(await stored(page), before);
      assert.equal((await stored(page)).referencePrices.length, 10000);
      await cancelAndSaveSettings(page);
      const after = await stored(page);
      assert.equal(after.referencePrices.length, 10000);
      assert.equal(
        after.referencePrices.some((entry) => entry.id === "limit-new-price"),
        false,
      );
      assert.deepEqual(after.referencePrices, before.referencePrices);
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/limits-verification.json",
    JSON.stringify(
      { checks, errors, checkedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
