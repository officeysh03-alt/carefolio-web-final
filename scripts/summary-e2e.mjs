import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const context = await browser.newContext({
  viewport: { width: 1440, height: 1050 },
  acceptDownloads: true,
  timezoneId: "Asia/Seoul",
});
const page = await context.newPage();
const checks = [];
const errors = [];
const requests = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("request", (request) => requests.push(request.url()));
const button = (name) => page.getByRole("button", { name, exact: true });
const option = (name) => page.getByRole("switch", { name, exact: true });
const privateName = "SUMMARY-DEVICE-NAME-PRIVATE";
const serial = "SUMMARY-SERIAL-PRIVATE-XYZ";
const notes = [
  "SUMMARY-USAGE-PRIVATE",
  "SUMMARY-ISSUES-PRIVATE",
  "SUMMARY-WARRANTY-NOTE-PRIVATE",
  "SUMMARY-REPAIR-PART-PRIVATE",
  "SUMMARY-REPAIR-NOTE-PRIVATE",
  "SUMMARY-COMPARISON-REASON-PRIVATE",
  "SUMMARY-COMPARISON-SOURCE-PRIVATE",
];
const receipt = {
  kind: "order",
  name: "SUMMARY-RECEIPT-FILENAME-PRIVATE.png",
  text: "SUMMARY-RAW-RECEIPT-PRIVATE",
  uri: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
  createdAt: "2026-10-01",
};
const amountTexts = [
  "987,654,321원",
  "456,789원",
  "1,111,111원",
  "2,222,222원",
  "333,333원",
];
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
      id: "summary-private-device",
      name: privateName,
      model: "Galaxy S24",
      brand: "Samsung",
      category: "phone",
      country: "대한민국",
      condition: "new",
      purchaseDate: "2026-01-01",
      store: "가상 검사 구매처",
      price: 987654321,
      serial,
      receipt,
      profile: {
        storageGB: 256,
        batteryHealth: 87,
        grade: "good",
        usage: notes[0],
        issues: notes[1],
        inputMethod: "order",
        checkedAt: "2026-10-01",
        preparation: ["backup"],
      },
      warranty: [
        {
          item: "본체",
          state: "confirmed",
          start: "2026-01-01",
          expiry: "2028-01-01",
          source: "https://www.samsungsvc.co.kr/info/fee?tab=assure",
          checkedAt: "2026-10-01",
          note: notes[2],
        },
      ],
      repairs: [
        {
          id: "summary-repair",
          date: "2026-10-01",
          part: notes[3],
          cost: 456789,
          note: notes[4],
          warrantyExpiry: "2027-10-01",
        },
      ],
      comparisons: [
        {
          id: "summary-comparison",
          date: "2026-10-01",
          repair: 1111111,
          replacement: 2222222,
          resale: 333333,
          replacementType: "new",
          reason: notes[5],
          source: notes[6],
        },
      ],
    },
    {
      id: "summary-unknown-device",
      name: "SUMMARY-UNKNOWN-DEVICE",
      model: "Unknown Purchase Device",
      brand: "기타",
      category: "other",
      country: "대한민국",
      condition: "used",
      purchaseDate: "",
      purchaseDateUnknown: true,
      store: "",
      price: 0,
      purchasePriceUnknown: true,
      serial: "",
      repairs: [],
      warranty: [
        {
          item: "본체",
          state: "needs-check",
          start: "",
          source: "",
          checkedAt: "2026-10-01",
          note: "",
        },
      ],
    },
  ],
};
async function stored() {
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
async function summary(name) {
  await page
    .getByRole("button", { name: `${name} 상세 보기`, exact: true })
    .click();
  await button("요약 내보내기").click();
  await button("기기 요약 파일 내보내기").waitFor();
}
async function download() {
  const downloading = page.waitForEvent("download");
  await button("기기 요약 파일 내보내기").click();
  const downloaded = await downloading;
  const day = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"));
  assert.equal(
    downloaded.suggestedFilename(),
    `carefolio-device-summary-${day}.txt`,
  );
  const text = await readFile(await downloaded.path(), "utf8");
  assert.match(text, /^케어폴리오 기기 요약\n/);
  return text;
}
function assertAbsent(text, values) {
  for (const value of values)
    assert.equal(
      text.includes(value),
      false,
      `unexpected private field: ${value}`,
    );
}
function assertReceiptAbsent(text) {
  assertAbsent(text, [
    privateName,
    receipt.name,
    receipt.text,
    receipt.uri,
    "data:image/",
  ]);
}
async function check(name, action) {
  await action();
  checks.push(name);
  console.log("PASS", name);
}

try {
  // A fresh origin document provides IndexedDB without loading or editing any
  // real user's app state. Every exported value below is synthetic test data.
  await page.goto(`${origin}/metadata.json`);
  await page.evaluate(
    (data) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("carefolio-v1", 1);
        request.onupgradeneeded = () =>
          request.result.createObjectStore("records");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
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
  await page.goto(origin);
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
  const baseline = await stored();
  await summary(privateName);
  await check(
    "default summary excludes serial, amounts, free text, device nickname and all receipt material",
    async () => {
      for (const label of ["일련번호 포함", "금액 포함", "자유 입력 메모 포함"])
        assert.equal(await option(label).isChecked(), false);
      const text = await download();
      assertAbsent(text, [serial, ...amountTexts, ...notes]);
      assertReceiptAbsent(text);
      assert.match(text, /모델명: Galaxy S24/);
      assert.match(text, /입력 자료 종류: 주문내역/);
      assert.match(text, /저장한 기록을 정리한 자료/);
    },
  );
  await check(
    "serial opt-in includes only serial while amounts and notes remain excluded",
    async () => {
      await option("일련번호 포함").check();
      const text = await download();
      assert.ok(text.includes(serial));
      assertAbsent(text, [...amountTexts, ...notes]);
      assertReceiptAbsent(text);
    },
  );
  await check(
    "amount opt-in includes saved purchase, repair and comparison amounts without serial or notes",
    async () => {
      await option("일련번호 포함").uncheck();
      await option("금액 포함").check();
      const text = await download();
      for (const amount of amountTexts)
        assert.ok(text.includes(amount), amount);
      assertAbsent(text, [serial, ...notes]);
      assertReceiptAbsent(text);
    },
  );
  await check(
    "notes opt-in includes only chosen free-text fields and still excludes receipt originals",
    async () => {
      await option("금액 포함").uncheck();
      await option("자유 입력 메모 포함").check();
      const text = await download();
      for (const note of notes) assert.ok(text.includes(note), note);
      assertAbsent(text, [serial, ...amountTexts]);
      assertReceiptAbsent(text);
      await option("일련번호 포함").check();
      await option("금액 포함").check();
      const all = await download();
      assert.ok(all.includes(serial));
      for (const value of [...notes, ...amountTexts])
        assert.ok(all.includes(value), value);
      assertReceiptAbsent(all);
    },
  );
  await check(
    "another device resets privacy options and unknown purchase data is never written as zero",
    async () => {
      await button("닫기").click();
      await summary("SUMMARY-UNKNOWN-DEVICE");
      for (const label of ["일련번호 포함", "금액 포함", "자유 입력 메모 포함"])
        assert.equal(await option(label).isChecked(), false);
      await option("금액 포함").check();
      const text = await download();
      assert.match(text, /구매일: 알 수 없음/);
      assert.match(text, /구매 금액: 알 수 없음/);
      assert.doesNotMatch(text, /구매 금액: 0원/);
      assertAbsent(text, [serial, ...notes, ...amountTexts]);
      assertReceiptAbsent(text);
    },
  );
  await check(
    "summary exports leave saved data untouched and make no external requests",
    async () => {
      assert.deepEqual(await stored(), baseline);
      assert.deepEqual(errors, []);
      assert.deepEqual(
        requests.filter(
          (url) =>
            /^https?:/.test(url) &&
            new URL(url).origin !== new URL(origin).origin,
        ),
        [],
      );
    },
  );
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/summary-verification.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
} finally {
  await context.close();
  await browser.close();
}
