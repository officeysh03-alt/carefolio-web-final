import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const checks = [],
  errors = [],
  duplicateKeyErrors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const reference = (id, model = "UNMATCHED-MODEL", price = 100000) => ({
  id,
  model,
  price,
  storageGB: 256,
  grade: "good",
  kind: "listing",
  source: `합성 관리 검사 ${id}`,
  sourceUrl: `https://market.example.com/management/${id}`,
  observedAt: today(),
  sample: true,
});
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
async function installFixture(page, data) {
  await page.evaluate(
    (data) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("carefolio-v1", 1);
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
    data,
  );
  await page.reload();
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
}
async function check(name, action) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1050 },
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /same key|unique.*key/i.test(message.text())
    )
      duplicateKeyErrors.push(message.text());
  });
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
async function deleteFirst(page) {
  await button(page, "참고가격 삭제").first().click();
  await button(page, "이 참고가격 삭제").click();
  await button(page, "이 참고가격 삭제").waitFor({ state: "hidden" });
}

try {
  await check(
    "CSV rows without a matching device remain visible and deletable with incomplete profiles",
    async (page) => {
      await button(page, "수리·교체 비교").click();
      const choosing = page.waitForEvent("filechooser");
      await button(page, "참고가격 CSV 가져오기").click();
      const csv = `model,storageGB,grade,kind,price,source,sourceUrl,observedAt,sample\nUNMATCHED-MODEL,256,good,listing,100000,합성 미일치 자료,https://market.example.com/management/orphan,${today()},true\n`;
      await (
        await choosing
      ).setFiles({
        name: "synthetic-orphan.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csv),
      });
      await page.getByText("CSV 검토 결과", { exact: true }).waitFor();
      await page
        .getByRole("switch", { name: "CSV 출처와 확인일 확인", exact: true })
        .check();
      await button(page, "검토한 참고가격 가져오기").click();
      await page
        .getByText("CSV 검토 결과", { exact: true })
        .waitFor({ state: "hidden" });
      await page.getByText("전체 참고가격 1건", { exact: true }).waitFor();
      await page
        .getByText("UNMATCHED-MODEL · 256GB · 양호", { exact: true })
        .waitFor();
      assert.equal(await field(page, "참고가격 (원)").count(), 0);
      await deleteFirst(page);
      assert.deepEqual((await stored(page)).referencePrices, []);
    },
  );
  await check(
    "global reference management works with no registered devices",
    async (page) => {
      const data = await stored(page);
      data.devices = [];
      data.referencePrices = [reference("no-device")];
      await installFixture(page, data);
      await button(page, "수리·교체 비교").click();
      await page.getByText("전체 참고가격 1건", { exact: true }).waitFor();
      await deleteFirst(page);
      const after = await stored(page);
      assert.equal(after.devices.length, 0);
      assert.equal(after.referencePrices.length, 0);
    },
  );
  await check(
    "all-record scope does not pool unrelated models into current-device statistics",
    async (page) => {
      const data = await stored(page);
      data.devices = [
        {
          ...data.devices[0],
          name: "관리 범위 검사 기기",
          model: "MANAGED-MODEL",
          demo: false,
          profile: {
            storageGB: 256,
            grade: "good",
            usage: "",
            issues: "",
            inputMethod: "manual",
          },
        },
      ];
      data.referencePrices = [
        { ...reference("one", "MANAGED-MODEL", 100000), sample: false },
        { ...reference("two", "MANAGED-MODEL", 200000), sample: false },
        { ...reference("three", "MANAGED-MODEL", 300000), sample: false },
        { ...reference("other", "UNMATCHED-MODEL", 9000000), sample: false },
      ];
      await installFixture(page, data);
      await button(page, "수리·교체 비교").click();
      await page
        .getByText("이 기기 조건의 자료 3건", { exact: true })
        .waitFor();
      await page.getByText("중앙값 200,000원", { exact: true }).waitFor();
      await button(page, "전체 참고가격 자료").click();
      await page.getByText("전체 참고가격 4건", { exact: true }).waitFor();
      await page
        .getByText("UNMATCHED-MODEL · 256GB · 양호", { exact: true })
        .waitFor();
      await page.getByText("중앙값 200,000원", { exact: true }).waitFor();
      await button(page, "현재 기기 조건 자료").click();
      await page
        .getByText("이 기기 조건의 자료 3건", { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByText("UNMATCHED-MODEL · 256GB · 양호", { exact: true })
          .count(),
        0,
      );
    },
  );
  await check(
    "legacy identical IDs render once and delete safely without duplicate React keys",
    async (page) => {
      const data = await stored(page);
      const repeated = reference("legacy-identical");
      data.referencePrices = [repeated, { ...repeated }];
      await installFixture(page, data);
      await button(page, "수리·교체 비교").click();
      await page.getByText("전체 참고가격 1건", { exact: true }).waitFor();
      assert.equal(await button(page, "참고가격 삭제").count(), 1);
      await deleteFirst(page);
      assert.equal((await stored(page)).referencePrices.length, 0);
    },
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(duplicateKeyErrors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/reference-management-verification.json",
    JSON.stringify(
      {
        checks,
        errors,
        duplicateKeyErrors,
        fixtures: "synthetic isolated storage and CSV",
        checkedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
