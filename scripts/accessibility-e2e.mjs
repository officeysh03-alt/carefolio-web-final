import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { launchBrowser } from "./browser-runtime.mjs";
import { defaultSettings, makeDemo } from "../src/domain.ts";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const contexts = [];
const checks = [];
const errors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });

async function isolated(reducedMotion) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1050 },
    reducedMotion,
  });
  contexts.push(context);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  return page;
}
async function ready(page) {
  await page.goto(origin);
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
}
async function focusedInside(page, dialog) {
  assert.equal(
    await dialog.evaluate((element) =>
      element.contains(document.activeElement),
    ),
    true,
    "Keyboard focus left the active dialog.",
  );
}
async function waitForDialog(page, name) {
  const dialog = page.getByRole("dialog", { name, exact: true });
  await dialog.waitFor({ state: "visible", timeout: 5000 });
  await page.waitForFunction(
    () => !!document.activeElement?.closest('[role="dialog"]'),
    undefined,
    { timeout: 5000 },
  );
  return dialog;
}
async function closeAndRestore(page, dialog, opener) {
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden", timeout: 5000 });
  assert.equal(
    await opener.evaluate((element) => document.activeElement === element),
    true,
    "Closing the dialog did not restore its opening control.",
  );
}
async function check(name, action) {
  await action();
  checks.push(name);
  console.log("PASS", name);
}

try {
  for (const motion of ["no-preference", "reduce"]) {
    await check(
      `${motion}: named registration dialog contains Tab/Shift+Tab and Escape restores focus`,
      async () => {
        const page = await isolated(motion);
        await ready(page);
        const opener = button(page, "기기 등록").first();
        await opener.focus();
        await page.keyboard.press("Enter");
        const dialog = await waitForDialog(page, "새 기기 등록");
        await focusedInside(page, dialog);
        for (let i = 0; i < 16; i++) {
          await page.keyboard.press("Tab");
          await focusedInside(page, dialog);
        }
        for (let i = 0; i < 5; i++) {
          await page.keyboard.press("Shift+Tab");
          await focusedInside(page, dialog);
        }
        await closeAndRestore(page, dialog, opener);
      },
    );
  }

  await check(
    "reduced motion: detail checkbox keys and validation alert remain available before Escape restores focus",
    async () => {
      const page = await isolated("reduce");
      const name = "키보드 접근성 검사용 기기";
      const demo = makeDemo()[0];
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
              tx.onabort = () => {
                db.close();
                reject(tx.error);
              };
            };
          }),
        {
          version: 1,
          settings: { ...defaultSettings },
          seeded: true,
          referencePrices: [],
          devices: [
            {
              ...demo,
              id: "keyboard-accessibility-device",
              name,
              brand: "Samsung",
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
        },
      );
      await ready(page);
      const opener = button(page, `${name} 상세 보기`);
      await opener.focus();
      await page.keyboard.press("Enter");
      const dialog = await waitForDialog(page, name);
      await button(page, "상태·판매 준비").focus();
      await page.keyboard.press("Enter");
      const label = "사진·연락처 등 필요한 정보를 백업하고 복원 가능 여부 확인";
      const checkbox = page.getByRole("checkbox", { name: label, exact: true });
      await checkbox.focus();
      await page.keyboard.press("Space");
      await page
        .getByRole("checkbox", { name: label, exact: true, checked: true })
        .waitFor();
      await focusedInside(page, dialog);
      await page.keyboard.press("Enter");
      await page
        .getByRole("checkbox", { name: label, exact: true, checked: false })
        .waitFor();
      await page
        .getByRole("textbox", { name: "저장 용량 (GB, 선택)", exact: true })
        .fill("0");
      await button(page, "기기 상태·판매 준비 저장").focus();
      await page.keyboard.press("Enter");
      const alert = dialog.getByRole("alert");
      await alert.waitFor();
      assert.match(await alert.textContent(), /용량은 1~16,384GB/);
      await focusedInside(page, dialog);
      await closeAndRestore(page, dialog, opener);
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/accessibility-verification.json",
    JSON.stringify(
      { checks, errors, checkedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
} finally {
  for (const context of contexts) await context.close();
  await browser.close();
}
