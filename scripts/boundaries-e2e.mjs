import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const errors = [];
const checks = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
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
async function isolated(action) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    timezoneId: "Asia/Seoul",
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await action(page);
  } finally {
    await context.close();
  }
}
async function check(name, action) {
  await isolated(action);
  checks.push(name);
  console.log("PASS", name);
}
async function open(page) {
  await page.goto(origin);
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
}

try {
  await check(
    "Galaxy Watch is not automatically a phone and manual phone selection cannot create guessed phone warranties",
    async (page) => {
      await open(page);
      await button(page, "기기 등록").first().click();
      await button(page, "온라인 영수증 텍스트").click();
      await field(page, "온라인 영수증 내용").fill(
        "상품명: Galaxy Watch7\n모델명: Galaxy Watch7\n구매일: 2026.09.10\n결제 금액: 300,000원",
      );
      await button(page, "정보 가져오고 확인하기").click();
      assert.equal(await field(page, "내 기기 이름").inputValue(), "Galaxy Watch7");
      assert.equal(
        await field(page, "모델명·모델번호").inputValue(),
        "Galaxy Watch7",
      );
      assert.equal(
        await button(page, "기타").last().getAttribute("aria-pressed"),
        "true",
      );
      assert.equal(
        await button(page, "스마트폰").getAttribute("aria-pressed"),
        "false",
      );
      await button(page, "스마트폰").click();
      assert.equal(
        await button(page, "스마트폰").getAttribute("aria-pressed"),
        "true",
      );
      await button(page, "기기 등록하기").click();
      await button(page, "기기 등록하기").waitFor({ state: "hidden" });
      const watch = (await stored(page)).devices.find(
        (device) => device.name === "Galaxy Watch7",
      );
      assert.equal(watch.brand, "Samsung");
      assert.equal(watch.category, "phone");
      assert.equal(watch.warranty.length, 1);
      assert.equal(watch.warranty[0].state, "needs-check");
      assert.equal(watch.warranty[0].expiry, undefined);
      assert.equal(
        watch.warranty.some((item) => item.item === "배터리"),
        false,
      );
      await page
        .getByRole("button", { name: "Galaxy Watch7 상세 보기", exact: true })
        .click();
      await page.getByText("보증 확인이 필요해요", { exact: true }).waitFor();
    },
  );

  await check(
    "reference summaries expire at local midnight without reload when the last 30-day evidence becomes 31 days old",
    async (page) => {
      assert.equal(typeof page.clock?.install, "function");
      await page.clock.install({ time: new Date("2026-11-11T23:59:10+09:00") });
      await open(page);
      const fixture = {
        version: 1,
        seeded: true,
        settings: {
          reminders: false,
          leadDays: [30, 7],
          notificationState: "off",
          notificationIds: [],
        },
        devices: [
          {
            id: "midnight-device",
            name: "자정 경계 검사 가상 기기",
            model: "Galaxy S24",
            brand: "Samsung",
            category: "phone",
            country: "대한민국",
            condition: "new",
            purchaseDate: "2026-01-01",
            store: "자동 검사 가상 구매처",
            price: 500000,
            serial: "",
            repairs: [],
            warranty: [
              {
                item: "본체",
                start: "2026-01-01",
                expiry: "2028-01-01",
                state: "estimated",
                source: "",
                checkedAt: "2026-11-11",
                note: "자동 검사 가상 보증",
              },
            ],
            profile: {
              storageGB: 256,
              grade: "good",
              usage: "자동 검사",
              issues: "",
              inputMethod: "manual",
              checkedAt: "2026-11-11",
              preparation: [],
            },
          },
        ],
        referencePrices: [200000, 300000, 400000].map((price, index) => ({
          id: `midnight-price-${index}`,
          model: "Galaxy S24",
          storageGB: 256,
          grade: "good",
          kind: "listing",
          price,
          source: `자동 검사 가상 자료 ${index}`,
          sourceUrl: `https://market.example.com/midnight/${index}`,
          observedAt: "2026-10-12",
          sample: false,
        })),
      };
      await page.evaluate(
        (data) =>
          new Promise((resolve, reject) => {
            const opening = indexedDB.open("carefolio-v1", 1);
            opening.onerror = () => reject(opening.error);
            opening.onsuccess = () => {
              const db = opening.result;
              const tx = db.transaction("records", "readwrite");
              tx.objectStore("records").put(data, "app");
              tx.oncomplete = () => {
                db.close();
                resolve();
              };
              tx.onerror = () => {
                db.close();
                reject(tx.error);
              };
            };
          }),
        fixture,
      );
      await page.reload();
      await page
        .getByText("내 기기를 위한 작은 습관", { exact: true })
        .waitFor();
      await button(page, "수리·교체 비교").click();
      await page.getByText("중앙값 300,000원", { exact: true }).waitFor();
      assert.equal(
        await page.getByText("자료 부족", { exact: true }).count(),
        2,
      );
      const before = await page.evaluate(() =>
        new Date().toLocaleDateString("sv-SE"),
      );
      assert.equal(before, "2026-11-11");
      await page.clock.runFor(61000);
      await page.waitForFunction(
        () => !document.body.innerText.includes("중앙값"),
      );
      assert.equal(
        await page.getByText("자료 부족", { exact: true }).count(),
        3,
      );
      assert.equal(await page.getByText(/중앙값/).count(), 0);
      assert.equal(
        await page.evaluate(() => new Date().toLocaleDateString("sv-SE")),
        "2026-11-12",
      );
      assert.equal((await stored(page)).referencePrices.length, 3);
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/boundaries-verification.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
} finally {
  await browser.close();
}
