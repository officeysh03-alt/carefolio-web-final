import { stripTypeScriptTypes } from "node:module";
import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const checks = [];
const errors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
async function context() {
  const value = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  value.on("page", (page) =>
    page.on("pageerror", (error) => errors.push(error.message)),
  );
  return value;
}
async function home(page) {
  await page.goto(origin);
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
}
async function rawData(page) {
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
async function replaceRaw(page, data) {
  await page.evaluate(
    (value) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("carefolio-v1", 1);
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
}
async function check(name, action) {
  await action();
  checks.push(name);
  console.log("PASS", name);
}
try {
  await check(
    "concurrent first visits adopt one seed without a storage error",
    async () => {
      const session = await context();
      try {
        // Both reads must observe the empty store before either seed is written.
        // Delay only delivery of the successful read callback, not IDB's result.
        let arrivals = 0;
        let release;
        const barrier = new Promise((resolve) => {
          release = resolve;
        });
        await session.exposeBinding("__carefolioSeedBarrier", async () => {
          if (++arrivals === 2) release();
          await barrier;
        });
        await session.addInitScript(() => {
          const get = IDBObjectStore.prototype.get;
          const success = Object.getOwnPropertyDescriptor(
            IDBRequest.prototype,
            "onsuccess",
          );
          IDBObjectStore.prototype.get = function (key) {
            const request = get.call(this, key);
            if (key !== "app") return request;
            Object.defineProperty(request, "onsuccess", {
              configurable: true,
              set(handler) {
                success.set.call(request, (event) => {
                  if (
                    request.result === undefined &&
                    !window.__carefolioSeedRead
                  ) {
                    window.__carefolioSeedRead = true;
                    window
                      .__carefolioSeedBarrier()
                      .then(() => handler.call(request, event));
                  } else handler.call(request, event);
                });
              },
            });
            return request;
          };
        });
        const [first, second] = await Promise.all([
          session.newPage(),
          session.newPage(),
        ]);
        await Promise.all([home(first), home(second)]);
        assert.equal(arrivals, 2);
        const data = await rawData(first);
        assert.equal(data.devices.length, 4);
        assert.equal(new Set(data.devices.map((device) => device.id)).size, 4);
        assert.deepEqual(await rawData(second), data);
      } finally {
        await session.close();
      }
    },
  );
  await check(
    "malformed local records show an error and remain untouched",
    async () => {
      const session = await context();
      try {
        const page = await session.newPage();
        await home(page);
        const damaged = {
          ...(await rawData(page)),
          devices: null,
          preservationMarker: "keep",
        };
        await replaceRaw(page, damaged);
        await page.reload();
        await page.getByText(/저장된 기록 형식에 오류가 있어/).waitFor();
        await button(page, "다시 시도").waitFor();
        const recovery = page.waitForEvent("download");
        await button(page, "진단용 사본 내보내기").click();
        const copy = JSON.parse(
          await readFile(await (await recovery).path(), "utf8"),
        );
        assert.equal(copy.kind, "carefolio-recovery");
        assert.deepEqual(copy.record, damaged);
        assert.deepEqual(await rawData(page), damaged);
      } finally {
        await session.close();
      }
    },
  );
  await check(
    "valid saved reminder preferences survive validation and another save",
    async () => {
      const session = await context();
      try {
        const page = await session.newPage();
        await home(page);
        const data = await rawData(page);
        data.settings = {
          ...data.settings,
          reminders: true,
          leadDays: [1],
          notificationState: "web",
        };
        await replaceRaw(page, data);
        await page.reload();
        await page
          .getByText("내 기기를 위한 작은 습관", { exact: true })
          .waitFor();
        await button(page, "설정").click();
        const enabled = await page
          .getByRole("switch", { name: "보증 만료 알림" })
          .evaluate(
            (node) =>
              node.getAttribute("aria-checked") === "true" ||
              node.checked === true,
          );
        assert.equal(enabled, true);
        await button(page, "만료 7일 전").click();
        await page
          .getByText("앱 내 보증 알림을 켰어요.", { exact: true })
          .waitFor();
        const updated = await rawData(page);
        assert.equal(updated.settings.reminders, true);
        assert.deepEqual(
          updated.settings.leadDays.slice().sort((a, b) => a - b),
          [1, 7],
        );
      } finally {
        await session.close();
      }
    },
  );
  await check(
    "aborted write keeps prior records and form input and permits retry",
    async () => {
      const session = await context();
      try {
        const page = await session.newPage();
        await home(page);
        const before = await rawData(page);
        await page.evaluate(() => {
          const put = IDBObjectStore.prototype.put;
          window.__carefolioAbortSave = true;
          IDBObjectStore.prototype.put = function (...args) {
            const request = put.apply(this, args);
            if (window.__carefolioAbortSave && args[1] === "app") {
              const transaction = this.transaction;
              request.addEventListener("success", () => transaction.abort(), {
                once: true,
              });
            }
            return request;
          };
        });
        await button(page, "기기 등록").first().click();
        await button(page, "직접 입력").click();
        await button(page, "제품 정보 입력하기").click();
        await field(page, "내 기기 이름").fill("저장 실패 후 보존할 입력");
        await button(page, "모델명·모델번호 추가 (선택)").click();
        await field(page, "모델명·모델번호").fill("iPhone 15 Pro");
        await field(page, "구매일").fill("2026-09-10");
        await field(page, "구매 금액 (원)").fill("123000");
        await button(page, "기기 등록하기").click();
        await page.getByText(/저장하지 못했어요/).waitFor();
        assert.deepEqual(await rawData(page), before);
        assert.equal(
          await field(page, "내 기기 이름").inputValue(),
          "저장 실패 후 보존할 입력",
        );
        assert.equal(
          await field(page, "구매 금액 (원)").inputValue(),
          "123000",
        );
        await page.evaluate(() => {
          window.__carefolioAbortSave = false;
        });
        await button(page, "기기 등록하기").click();
        await button(page, "기기 등록하기").waitFor({ state: "hidden" });
        const after = await rawData(page);
        assert.equal(after.devices.length, before.devices.length + 1);
        assert.ok(
          after.devices.some(
            (device) => device.name === "저장 실패 후 보존할 입력",
          ),
        );
      } finally {
        await session.close();
      }
    },
  );
  await check(
    "same-module concurrent saves accept exactly one snapshot",
    async () => {
      const sources = {};
      for (const name of [
        "profile",
        "reference-prices",
        "receipt-rows",
        "product-support",
        "domain",
        "storage-errors",
        "storage.web",
      ]) {
        sources[name] = stripTypeScriptTypes(
          await readFile(new URL(`../src/${name}.ts`, import.meta.url), "utf8"),
        );
      }
      const session = await context();
      try {
        const page = await session.newPage();
        // Same-origin IDB without loading the application bundle or its singleton.
        await page.goto(`${origin}/metadata.json`);
        const result = await page.evaluate(async (source) => {
          const urls = [];
          const moduleUrl = (text) => {
            const url = URL.createObjectURL(
              new Blob([text], { type: "text/javascript" }),
            );
            urls.push(url);
            return url;
          };
          try {
            const profileUrl = moduleUrl(source.profile);
            const pricesUrl = moduleUrl(source["reference-prices"]);
            const domainUrl = moduleUrl(
              source.domain
                .replace('"./product-support.ts"', JSON.stringify(moduleUrl(source["product-support"])))
                .replace('"./receipt-rows.ts"', JSON.stringify(moduleUrl(source["receipt-rows"])))
                .replace('"./profile.ts"', JSON.stringify(profileUrl))
                .replace('"./reference-prices.ts"', JSON.stringify(pricesUrl)),
            );
            const errorUrl = moduleUrl(source["storage-errors"]);
            const storageUrl = moduleUrl(
              source["storage.web"]
                .replace('"./domain"', JSON.stringify(domainUrl))
                .replace('"./storage-errors"', JSON.stringify(errorUrl)),
            );
            const domain = await import(domainUrl);
            const storage = await import(storageUrl);
            await storage.loadData();
            const base = {
              version: 1,
              devices: [],
              settings: { ...domain.defaultSettings },
              seeded: true,
            };
            await storage.saveData(base);
            const [first, second] = domain.makeDemo().slice(0, 2);
            const results = await Promise.allSettled([
              storage.saveData({ ...base, devices: [first] }),
              storage.saveData({ ...base, devices: [second] }),
            ]);
            return {
              statuses: results.map((entry) => entry.status),
              rejectionNames: results
                .filter((entry) => entry.status === "rejected")
                .map((entry) => entry.reason?.name),
              savedIds: (await storage.loadData()).devices.map(
                (device) => device.id,
              ),
              expectedIds: [first.id, second.id],
            };
          } finally {
            urls.forEach((url) => URL.revokeObjectURL(url));
          }
        }, sources);
        assert.equal(
          result.statuses.filter((status) => status === "fulfilled").length,
          1,
        );
        assert.deepEqual(result.rejectionNames, ["StorageConflictError"]);
        assert.equal(result.savedIds.length, 1);
        assert.ok(result.expectedIds.includes(result.savedIds[0]));
      } finally {
        await session.close();
      }
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/storage-verification.json",
    JSON.stringify(
      { checks, errors, checkedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
