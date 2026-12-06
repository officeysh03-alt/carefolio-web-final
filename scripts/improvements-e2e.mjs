import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
const errors = [];
context.on("page", (page) =>
  page.on("pageerror", (error) => errors.push(error.message)),
);
const checks = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
async function open(page) {
  await page.goto(origin);
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
}
async function beginDirectForm(page) {
  // RN Web enables the modal focus trap at animationend. Filling before the
  // dialog is active can race that focus move, particularly across two tabs.
  await waitSheetClosed(page);
  await button(page, "기기 등록").first().click();
  await page
    .getByRole("dialog", { name: "새 기기 등록", exact: true })
    .waitFor();
  await button(page, "직접 입력").click();
  await button(page, "제품 정보 입력하기").click();
}
async function fillDirectForm(page, name) {
  await field(page, "내 기기 이름").fill(name);
  await button(page, "모델명·모델번호 추가 (선택)").click();
  await field(page, "모델명·모델번호").fill("iPhone 15 Pro");
  await field(page, "구매일").fill("2026-09-10");
  await assertForm(page, name);
}
async function waitSheetClosed(page) {
  await page.waitForFunction(
    () => document.querySelector('[aria-modal="true"]') === null,
  );
}
async function assertForm(page, name, price) {
  assert.equal(
    await page
      .getByRole("dialog", { name: "새 기기 등록", exact: true })
      .count(),
    1,
  );
  assert.equal(await field(page, "내 기기 이름").inputValue(), name);
  assert.equal(
    await field(page, "모델명·모델번호").inputValue(),
    "iPhone 15 Pro",
  );
  assert.equal(await field(page, "구매일").inputValue(), "2026-09-10");
  if (price !== undefined)
    assert.equal(await field(page, "구매 금액 (원)").inputValue(), price);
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
try {
  const page = await context.newPage();
  await open(page);
  await check("new visitors see samples separately from personal records and reminders", async () => {
    await page.getByText("샘플 기기 둘러보기", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: /^관리할 일:/ }).count(), 0);
    assert.equal(await button(page, "보증 일정을 캘린더로").isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: /상세 보기$/ }).count(), 4);
    await button(page, "새 기기 등록하기").click();
    await page.getByRole("dialog", { name: "새 기기 등록", exact: true }).waitFor();
    await button(page, "닫기").click();
    await waitSheetClosed(page);
  });
  await check(
    "blank price is rejected and explicit zero is preserved",
    async () => {
      await beginDirectForm(page);
      await fillDirectForm(page, "명시적인 0원 기기");
      await button(page, "기기 등록하기").click();
      await page.getByText(/구매 금액을 입력/).waitFor();
      assert.equal(
        (await stored(page)).devices.some(
          (d) => d.name === "명시적인 0원 기기",
        ),
        false,
      );
      await field(page, "구매 금액 (원)").fill("0");
      await button(page, "기기 등록하기").click();
      await button(page, "기기 등록하기").waitFor({ state: "hidden" });
      await waitSheetClosed(page);
      await page.getByText("새 기기를 등록했어요.", { exact: true }).waitFor();
      await page.getByText("관리 중인 기기 1대", { exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: /상세 보기$/ }).count(), 1);
      assert.equal((await stored(page)).devices.filter(d => d.demo).length, 4);
      assert.equal(
        (await stored(page)).devices.find((d) => d.name === "명시적인 0원 기기")
          .price,
        0,
      );
    },
  );
  await check(
    "multi-item receipt leaves basket total and name unapplied",
    async () => {
      await button(page, "기기 등록").first().click();
      await page
        .getByRole("dialog", { name: "새 기기 등록", exact: true })
        .waitFor();
      await button(page, "온라인 영수증 텍스트").click();
      await field(page, "온라인 영수증 내용").fill(
        "상품명: Galaxy S24\n상품명: Galaxy Buds3\n구매일: 2026.10.01\n합계: 1,200,000원",
      );
      await button(page, "정보 가져오고 확인하기").click();
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "");
      assert.equal(await field(page, "내 기기 이름").inputValue(), "");
      await page
        .getByText(/여러 (품목|상품|제품)/)
        .first()
        .waitFor();
      await button(page, "닫기").click();
      await waitSheetClosed(page);
      await button(page, "기기 등록").first().click();
      await button(page, "새로 작성").click();
      await button(page, "직접 입력").waitFor();
      await button(page, "닫기").click();
      await waitSheetClosed(page);
    },
  );
  await check(
    "stale tab cannot overwrite a saved device and can retry after reload",
    async () => {
      const other = await context.newPage();
      await open(other);
      assert.deepEqual(
        await stored(other),
        await stored(page),
        "Both tabs must start from one shared persisted snapshot.",
      );
      await beginDirectForm(page);
      await beginDirectForm(other);
      await fillDirectForm(page, "먼저 저장한 기기");
      await fillDirectForm(other, "다른 탭에서 입력한 기기");
      await field(page, "구매 금액 (원)").fill("100000");
      await field(other, "구매 금액 (원)").fill("200000");
      await assertForm(page, "먼저 저장한 기기", "100000");
      await assertForm(other, "다른 탭에서 입력한 기기", "200000");
      await button(page, "기기 등록하기").click();
      await button(page, "기기 등록하기").waitFor({ state: "hidden" });
      await waitSheetClosed(page);
      const firstPersisted = await stored(page);
      const firstDevice = firstPersisted.devices.find(
        (d) => d.name === "먼저 저장한 기기",
      );
      assert.ok(
        firstDevice,
        "The first tab must actually persist its named device before the stale tab attempts a write.",
      );
      assert.equal(firstDevice.price, 100000);
      assert.equal(
        firstPersisted.devices.some(
          (d) => d.name === "다른 탭에서 입력한 기기",
        ),
        false,
      );
      assert.deepEqual(
        await stored(other),
        firstPersisted,
        "Both pages must observe the first committed IndexedDB write.",
      );
      await assertForm(other, "다른 탭에서 입력한 기기", "200000");
      await button(other, "기기 등록하기").click();
      try {
        await other
          .getByText(/다른 탭에서 기록이 변경되어/)
          .waitFor({ timeout: 5000 });
      } catch (error) {
        console.log(
          "CAS_DIAGNOSTIC",
          JSON.stringify({
            firstPersistedNames: firstPersisted.devices.map((d) => d.name),
            currentPersistedNames: (await stored(other)).devices.map(
              (d) => d.name,
            ),
            firstDialogs: await page.locator('[aria-modal="true"]').count(),
            otherDialogs: await other.locator('[aria-modal="true"]').count(),
          }),
        );
        throw error;
      }
      assert.equal(
        await field(other, "내 기기 이름").inputValue(),
        "다른 탭에서 입력한 기기",
      );
      let data = await stored(other);
      assert.deepEqual(
        data,
        firstPersisted,
        "A stale write must leave the complete first snapshot unchanged.",
      );
      assert.ok(data.devices.some((d) => d.name === "먼저 저장한 기기"));
      assert.equal(
        data.devices.some((d) => d.name === "다른 탭에서 입력한 기기"),
        false,
      );
      await other.reload();
      await other
        .getByText("내 기기를 위한 작은 습관", { exact: true })
        .waitFor();
      await button(other, "기기 등록").first().click();
      await button(other, "불러오기").click();
      await other.getByRole("dialog", { name: "새 기기 등록", exact: true }).waitFor();
      await assertForm(other, "다른 탭에서 입력한 기기", "200000");
      await button(other, "기기 등록하기").click();
      await button(other, "기기 등록하기").waitFor({ state: "hidden" });
      await waitSheetClosed(other);
      data = await stored(other);
      assert.ok(data.devices.some((d) => d.name === "먼저 저장한 기기"));
      assert.ok(data.devices.some((d) => d.name === "다른 탭에서 입력한 기기"));
      await other.close();
      await page.reload();
      await page.getByText("지금 챙길 일", { exact: true }).waitFor();
    },
  );
  await check("care action opens the matching device details", async () => {
    const action = page.getByRole("button", {
      name: /^관리할 일: 명시적인 0원 기기/,
    });
    await action.click();
    await button(page, "기기 정보 수정").waitFor();
    await button(page, "닫기").click();
    await button(page, "닫기").waitFor({ state: "hidden" });
    await waitSheetClosed(page);
    await mkdir("qa", { recursive: true });
    await page.screenshot({
      path: "qa/improvements-desktop.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(
      () => document.documentElement.scrollWidth === window.innerWidth,
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      390,
    );
    await page.screenshot({
      path: "qa/improvements-mobile.png",
      fullPage: true,
    });
  });
  await check(
    "repeated conflicting backup merge does not add more copies",
    async () => {
      await page.setViewportSize({ width: 1440, height: 1000 });
      const original = await stored(page);
      const incoming = structuredClone(original);
      incoming.devices = [
        incoming.devices.find((d) => d.name === "명시적인 0원 기기"),
      ];
      incoming.devices[0].name = "백업 속 다른 이름";
      await button(page, "설정").click();
      async function restore() {
        const choosing = page.waitForEvent("filechooser");
        await button(page, "백업 파일 가져오기").click();
        await (
          await choosing
        ).setFiles({
          name: "conflict.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(incoming)),
        });
        await button(page, "복원하기").click();
        await page
          .getByText("백업 파일로 복원할까요?", { exact: true })
          .waitFor({ state: "hidden" });
      }
      await restore();
      assert.equal(
        (await stored(page)).devices.length,
        original.devices.length + 1,
      );
      await restore();
      const restored = await stored(page);
      assert.equal(restored.devices.length, original.devices.length + 1);
      assert.equal(
        restored.devices.filter((d) => d.name === "백업 속 다른 이름").length,
        1,
      );
      assert.ok(restored.devices.some((d) => d.name === "명시적인 0원 기기"));
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/improvements-verification.json",
    JSON.stringify(
      { checks, errors, checkedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
