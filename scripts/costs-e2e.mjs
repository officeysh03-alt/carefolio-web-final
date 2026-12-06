import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const context = await browser.newContext({
  viewport: { width: 1440, height: 1050 },
  timezoneId: "Asia/Seoul",
});
const errors = [];
const checks = [];
const page = await context.newPage();
page.on("pageerror", (error) => errors.push(error.message));
const button = (name) =>
  page.getByRole("button", {
    name: name === "내 기기" ? /^내 기기(?: \d+)?$/ : name,
    exact: name !== "내 기기",
  });
const field = (name) => page.getByRole("textbox", { name, exact: true });
const repair = () => field("확인한 수리비 (원)");
const replacement = () => field("교체 제품 가격 (원)");
const resale = () => field("현재 기기 예상 판매가 (원)");
async function stored() {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open("carefolio-v1", 1);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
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
async function saveComparison() {
  await button("이 비교를 기기에 저장").click();
  await page
    .getByText("비교 결과를 기기에 저장했어요.", { exact: true })
    .waitFor();
  await page
    .getByRole("button", {
      name: "이 비교를 기기에 저장",
      exact: true,
      disabled: false,
    })
    .waitFor();
}

try {
  await page.goto(origin);
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
  const devices = (await stored()).devices;
  const first = devices[0];
  const second = devices[1];
  assert.ok(
    first && second,
    "fresh context must provide two independent sample devices",
  );
  await button("수리·교체 비교").click();
  await button(first.name).click();
  await check(
    "malformed won amounts cannot create a comparison result or record",
    async () => {
      const baseline = await stored();
      for (const [target, label] of [
        [repair, "확인한 수리비"],
        [replacement, "교체 제품 가격"],
        [resale, "현재 기기 예상 판매가"],
      ]) {
        for (const invalid of [",", "1,2", "1e3", "1.5"]) {
          await repair().fill("1000");
          await replacement().fill("2000");
          await resale().fill("0");
          await target().fill(invalid);
          await button("비용 비교하기").click();
          await page
            .getByRole("alert")
            .getByText(
              `${label} 입력값을 확인해 주세요. 0원부터 100억 원까지 정수로 입력할 수 있어요.`,
              { exact: true },
            )
            .waitFor();
          assert.equal(
            await button("이 비교를 기기에 저장").count(),
            0,
            invalid,
          );
          assert.deepEqual(await stored(), baseline, invalid);
        }
      }
    },
  );
  await check(
    "correctly grouped won and explicit zero calculate and persist as numbers",
    async () => {
      await repair().fill("1,000");
      await replacement().fill("2,000");
      await resale().fill("");
      await button("비용 비교하기").click();
      await page
        .getByText("1,000원을 아낄 수 있어요.", { exact: true })
        .waitFor();
      await saveComparison();
      let records = (await stored()).devices.find(
        (device) => device.id === first.id,
      ).comparisons;
      assert.deepEqual(
        [
          records.at(-1).repair,
          records.at(-1).replacement,
          records.at(-1).resale,
        ],
        [1000, 2000, 0],
      );
      await repair().fill("0");
      await replacement().fill("0");
      await resale().fill("0");
      await button("비용 비교하기").click();
      await page.getByText("두 비용이 같아요", { exact: true }).waitFor();
      await saveComparison();
      records = (await stored()).devices.find(
        (device) => device.id === first.id,
      ).comparisons;
      assert.deepEqual(
        [
          records.at(-1).repair,
          records.at(-1).replacement,
          records.at(-1).resale,
        ],
        [0, 0, 0],
      );
    },
  );
  await check(
    "a sale surplus and its saving persist when a saved quote is loaded",
    async () => {
      await repair().fill("10000");
      await replacement().fill("100000");
      await resale().fill("120000");
      await button("비용 비교하기").click();
      await page
        .getByText("30,000원을 아낄 수 있어요.", { exact: true })
        .waitFor();
      await saveComparison();
      await page.reload();
      await button("수리·교체 비교").click();
      await button(first.name).click();
      await page
        .getByText("수리 10,000원 · 교체 순비용 -20,000원", { exact: true })
        .waitFor();
      await button("이 비교 불러오기").first().click();
      await page.getByText("-20,000원", { exact: true }).waitFor();
      await page
        .getByText("30,000원을 아낄 수 있어요.", { exact: true })
        .waitFor();
    },
  );
  await check(
    "switching the comparison device clears prices, reason, source and previous result",
    async () => {
      await repair().fill("12,000");
      await replacement().fill("340,000");
      await resale().fill("5,000");
      await field("고장 증상 · 교체 부품").fill("이전 기기의 가상 점검 견적");
      await field("가격 출처 · 확인일 (선택)").fill("이전 기기의 가상 출처");
      await button("중고 제품").click();
      await button("비용 비교하기").click();
      await button("이 비교를 기기에 저장").waitFor();
      const baseline = await stored();
      await button(second.name).click();
      for (const input of [
        repair(),
        replacement(),
        resale(),
        field("고장 증상 · 교체 부품"),
        field("가격 출처 · 확인일 (선택)"),
      ])
        assert.equal(await input.inputValue(), "");
      assert.equal(await button("이 비교를 기기에 저장").count(), 0);
      assert.equal(
        await button("새 제품").getAttribute("aria-pressed"),
        "true",
      );
      assert.deepEqual(await stored(), baseline);
    },
  );
  await button("내 기기").click();
  await page
    .getByRole("button", { name: `${first.name} 상세 보기`, exact: true })
    .click();
  await button("수리 기록").click();
  await button("수리 기록 추가").click();
  await field("수리 날짜").fill(
    await page.evaluate(() => new Date().toLocaleDateString("sv-SE")),
  );
  await field("교체 부품 · 증상").fill("자동 검사의 무상 점검");
  await check(
    "malformed repair cost leaves the form open and existing records unchanged",
    async () => {
      const baseline = await stored();
      for (const invalid of [",", "1,2", "1e3", "1.5"]) {
        await field("수리 비용 (원)").fill(invalid);
        await button("수리 기록 저장").click();
        await page.getByText(/수리 날짜와 금액을 확인/).waitFor();
        assert.equal(await field("수리 비용 (원)").inputValue(), invalid);
        assert.deepEqual(await stored(), baseline, invalid);
      }
    },
  );
  await check(
    "an explicitly free repair saves zero and survives reload",
    async () => {
      const before = (await stored()).devices.find(
        (device) => device.id === first.id,
      ).repairs.length;
      await field("수리 비용 (원)").fill("0");
      await button("수리 기록 저장").click();
      await field("수리 비용 (원)").waitFor({ state: "hidden" });
      let record = (await stored()).devices.find(
        (device) => device.id === first.id,
      );
      assert.equal(record.repairs.length, before + 1);
      assert.equal(record.repairs.at(-1).cost, 0);
      await page.getByText("무상", { exact: true }).waitFor();
      await page.reload();
      await page
        .getByText("내 기기를 위한 작은 습관", { exact: true })
        .waitFor();
      record = (await stored()).devices.find(
        (device) => device.id === first.id,
      );
      assert.equal(record.repairs.length, before + 1);
      assert.equal(record.repairs.at(-1).cost, 0);
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/costs-verification.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
} finally {
  await context.close();
  await browser.close();
}
