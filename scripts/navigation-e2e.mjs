import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { devices } from "playwright";
import { launchBrowser } from "./browser-runtime.mjs";

const home = new URL(process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082");
const local = ["127.0.0.1", "localhost", "[::1]"].includes(home.hostname);
const netlify = home.hostname.endsWith(".netlify.app");
const output = path.resolve("qa", "retest-nav", local ? "local" : home.hostname);
const browser = await launchBrowser();
const button = (page, name) => page.getByRole("button", { name, exact: true });
const runs = [];
const errors = [];
const checks = [
  "sample detail closes on Escape and restores keyboard focus to the device list",
  "warranty, receipts and more can be tapped above the hosting badge",
  "Back and Forward traverse the list and detail, including after explicit Close",
];

async function activate(page, control, touch) {
  if (touch) await control.tap();
  else await control.click();
}

async function addLocalBadge(context) {
  // Local previews do not run Netlify's badge loader. Exercise the collapsed
  // 197 x 64 CSS pixel hit area measured on the production mobile site.
  await context.addInitScript(() => {
    if (window !== window.top) return;
    document.addEventListener("DOMContentLoaded", () => {
      const frame = document.createElement("iframe");
      frame.id = "nl-badge-frame";
      frame.title = "Local test fixture for hosting badge";
      frame.style.cssText =
        "position:fixed;right:0;bottom:0;width:197px;height:64px;border:0;z-index:2147483647";
      frame.srcdoc = "<body style='background:#eee;font:14px sans-serif'>Local hosting badge fixture</body>";
      document.body.append(frame);
    }, { once: true });
  });
}

try {
  await mkdir(output, { recursive: true });
  for (const width of [320, 393]) {
    for (const [round, touch] of [true, true, false].entries()) {
      const context = await browser.newContext({
        ...(touch ? devices["Pixel 7"] : {}),
        viewport: { width, height: 800 },
        deviceScaleFactor: 1,
        locale: "ko-KR",
        reducedMotion: "reduce",
      });
      if (local) await addLocalBadge(context);
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(new URL("help.html", home).href);
      await page.goto(home.href);
      const badge = page.locator("#nl-badge-frame");
      if (local || netlify) await badge.waitFor({ state: "visible" });
      const badgeBox = (await badge.isVisible()) ? await badge.boundingBox() : null;
      for (const name of ["보증", "영수증", "더보기"]) {
        const tab = button(page, name);
        await tab.waitFor();
        const box = await tab.boundingBox();
        if (badgeBox) {
          assert.ok(box.y + box.height <= badgeBox.y, name + " overlaps the hosting badge");
        }
        await activate(page, tab, touch);
        if (name === "더보기") {
          const comparison = button(page, "수리·교체 비교");
          await comparison.waitFor();
          if (round === 0) {
            await page.screenshot({ path: path.join(output, "more-" + width + ".png") });
          }
          await activate(page, comparison, touch);
          await page.getByText("비용 비교하기", { exact: true }).waitFor();
        } else {
          await page.getByText(name === "보증" ? "보증 관리" : "영수증 보관함", { exact: true }).waitFor();
        }
        await activate(page, button(page, "홈"), touch);
      }
      await activate(page, button(page, "내 기기"), touch);
      const device = button(page, "iPhone 15 Pro 상세 보기");
      const dialog = page.getByRole("dialog", { name: "iPhone 15 Pro", exact: true });
      await device.focus();
      await page.keyboard.press("Enter");
      await dialog.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.ok(await device.evaluate((el) => el === document.activeElement));
      await page.keyboard.press("Enter");
      await dialog.waitFor();
      await page.goBack();
      await dialog.waitFor({ state: "hidden" });
      await page.getByRole("textbox", { name: "기기 검색" }).waitFor();
      assert.equal(page.url(), home.href);
      assert.ok(await device.evaluate((el) => el === document.activeElement));
      if (round === 0 && width === 393) {
        await page.screenshot({ path: path.join(output, "back-to-list.png") });
      }
      await page.goForward();
      await dialog.waitFor();
      await button(page, "닫기").click();
      await dialog.waitFor({ state: "hidden" });
      await page.goBack();
      await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
      await page.goForward();
      await page.getByRole("textbox", { name: "기기 검색" }).waitFor();
      await page.reload();
      await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
      runs.push({ width, height: 800, input: touch ? "touch" : "mouse", round: round + 1, badgeBox });
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  await writeFile(path.join(output, "verification.json"), JSON.stringify({
    url: home.href, browser: browser.version(), checkedAt: new Date().toISOString(),
    badge: local ? "synthetic local fixture" : "observed from hosting page", checks, runs, errors,
  }, null, 2));
  for (const check of checks) console.log("PASS", check);
} finally {
  await browser.close();
}
