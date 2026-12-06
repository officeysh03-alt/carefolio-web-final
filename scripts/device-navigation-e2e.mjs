import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { launchBrowser } from "./browser-runtime.mjs";

const target = new URL(process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082");
const output = path.resolve(process.env.CAREFOLIO_QA_OUTPUT ?? "qa/device-navigation", target.host.replaceAll(":", "-"));
const phone = "iPhone 15 Pro";
const laptop = "LG gram 17";
const browser = await launchBrowser();
const cases = [];
const errors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
const text = (page, value) => page.getByText(value, { exact: true });
const detail = (page, name) => page.getByRole("dialog", { name, exact: true });
const deviceButton = (page, name) => button(page, name + " 상세 보기");
const repair = (page) => field(page, "확인한 수리비 (원)");
const replacement = (page) => field(page, "교체 제품 가격 (원)");
const save = (page) => button(page, "이 비교를 기기에 저장");
const selected = (page, name) => button(page, name).getAttribute("aria-pressed");
const listResults = (page) => page.getByRole("button", { name: / 상세 보기$/ })
  .evaluateAll(nodes => nodes.map(node => node.getAttribute("aria-label")));

async function openList(page) {
  await page.getByRole("button", { name: /^내 기기(?: \d+)?$/ }).click();
  await field(page, "기기 검색").waitFor();
}

async function compareFromDetail(page, name) {
  await deviceButton(page, name).click();
  await button(detail(page, name), "수리·교체 비교").click();
  await repair(page).waitFor();
  assert.equal(await selected(page, name), "true");
}

async function calculate(page) {
  await repair(page).fill("10000");
  await replacement(page).fill("40000");
  await button(page, "비용 비교하기").click();
  await text(page, "30,000원을 아낄 수 있어요.").waitFor();
}

async function saveQuote(page) {
  await save(page).click();
  await text(page, "비교 결과를 기기에 저장했어요.").waitFor();
}

async function run(id, name, repeats, action) {
  for (let repeat = 1; repeat <= repeats; repeat++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 },
      deviceScaleFactor: 1, locale: "ko-KR", timezoneId: "Asia/Seoul", reducedMotion: "reduce" });
    const page = await context.newPage();
    page.on("pageerror", e => errors.push({ id, repeat, message: e.message }));
    const capture = async (file) => {
      if (repeat === 1) await page.screenshot({ path: path.join(output, file + ".png") });
    };
    let ready = false;
    try {
      const response = await page.goto(target.href, { waitUntil: "domcontentloaded" });
      assert.equal(response.status(), 200);
      await text(page, "내 기기를 위한 작은 습관").waitFor();
      ready = true;
      const observed = await action(page, capture);
      cases.push({ id, name, repeat, status: "PASS", observed });
    } catch (e) {
      cases.push({ id, name, repeat, status: ready ? "FAIL" : "BLOCKED", error: e.message });
      await page.screenshot({ path: path.join(output, id + "-failure-" + repeat + ".png") }).catch(() => {});
    } finally {
      await context.close();
    }
  }
  const unsuccessful = cases.find(r => r.id === id && r.status !== "PASS");
  console.log(unsuccessful?.status ?? "PASS", name);
}

try {
  await mkdir(output, { recursive: true });
  await run("N01", "each device detail opens its own comparison", 1, async page => {
    await openList(page);
    await compareFromDetail(page, phone);
    await openList(page);
    await compareFromDetail(page, laptop);
    return { first: phone, second: laptop };
  });

  await run("N02", "global and list searches follow the same query across screen sizes", 2,
    async (page, capture) => {
      const header = field(page, "전체 기기 검색");
      const list = field(page, "기기 검색");
      await header.fill("iPhone");
      await deviceButton(page, phone).waitFor();
      assert.equal(await list.inputValue(), "iPhone");
      await capture("N02-before");
      await list.fill("LG gram");
      await deviceButton(page, laptop).waitFor();
      const desktopResults = await listResults(page);
      assert.deepEqual(desktopResults, [laptop + " 상세 보기"]);
      assert.equal(await header.inputValue(), "LG gram");
      await capture("N02-after-desktop");
      await page.setViewportSize({ width: 393, height: 800 });
      await header.waitFor({ state: "hidden" });
      assert.equal(await list.inputValue(), "LG gram");
      const narrowResults = await listResults(page);
      assert.deepEqual(narrowResults, desktopResults);
      await capture("N02-after-narrow");
      await list.fill("");
      await deviceButton(page, phone).waitFor();
      assert.equal((await listResults(page)).length, 4);
      await page.setViewportSize({ width: 1440, height: 960 });
      assert.equal(await header.inputValue(), "");
      return { desktopResults, narrowResults, clearedCount: 4 };
    });

  await run("N03", "Back and Forward restore the quote device and save only to that device", 2,
    async (page, capture) => {
      await openList(page);
      await compareFromDetail(page, phone);
      await capture("N03-before-first-quote");
      await openList(page);
      await compareFromDetail(page, laptop);
      await page.goBack();
      await detail(page, laptop).waitFor();
      await page.goBack();
      await field(page, "기기 검색").waitFor();
      await page.goBack();
      await repair(page).waitFor();
      assert.equal(await selected(page, phone), "true");
      await capture("N03-after-back");
      await page.goForward();
      await field(page, "기기 검색").waitFor();
      await page.goForward();
      await detail(page, laptop).waitFor();
      await page.goForward();
      await repair(page).waitFor();
      assert.equal(await selected(page, laptop), "true");
      await page.goBack();
      await detail(page, laptop).waitFor();
      await page.goBack();
      await field(page, "기기 검색").waitFor();
      await page.goBack();
      await repair(page).waitFor();
      await calculate(page);
      await saveQuote(page);
      await text(page, "저장한 비교 1건").waitFor();
      assert.equal(await selected(page, phone), "true");
      await text(page, "저장한 비교 1건").scrollIntoViewIfNeeded();
      await capture("N03-after-saved");
      await button(page, laptop).click();
      await text(page, "저장한 비교 0건").waitFor();
      return { back: phone, forward: laptop, savedToPhone: 1, savedToLaptop: 0 };
    });

  await run("N04", "switching device keeps saved comparisons separate and clears bound inputs", 1,
    async page => {
      await openList(page);
      await compareFromDetail(page, laptop);
      await calculate(page);
      await saveQuote(page);
      await button(page, phone).click();
      await text(page, "저장한 비교 0건").waitFor();
      assert.equal(await repair(page).inputValue(), "");
      assert.equal(await replacement(page).inputValue(), "");
      await button(page, laptop).click();
      await text(page, "저장한 비교 1건").waitFor();
      await button(page, "이 비교 불러오기").click();
      assert.equal(await repair(page).inputValue(), "10000");
      return { phone: 0, laptop: 1, loadedRepair: 10000 };
    });

  await run("N05", "search, category and sort survive closing a filtered device detail", 1,
    async page => {
      await openList(page);
      await button(page, "노트북").click();
      await field(page, "기기 검색").fill("iPhone");
      await text(page, "검색 결과가 없어요").waitFor();
      await field(page, "기기 검색").fill("gram");
      await button(page, "최근 구매순").click();
      await deviceButton(page, laptop).focus();
      await page.keyboard.press("Enter");
      await detail(page, laptop).waitFor();
      await page.keyboard.press("Escape");
      await detail(page, laptop).waitFor({ state: "hidden" });
      await button(page, "보증 만료순").waitFor();
      assert.equal(await field(page, "기기 검색").inputValue(), "gram");
      assert.deepEqual(await listResults(page), [laptop + " 상세 보기"]);
      return { query: "gram", sort: "보증 만료순", result: laptop };
    });

  await run("N06", "a deleted comparison target can be reassigned without losing the calculated quote", 2,
    async (page, capture) => {
      await openList(page);
      await compareFromDetail(page, phone);
      await openList(page);
      await deviceButton(page, phone).click();
      await button(detail(page, phone), "기기 삭제").click();
      await button(page, "확인").click();
      await text(page, "기기를 삭제했어요.").waitFor();
      await button(page, "수리·교체 비교").click();
      const guidance = page.getByText(/이전 비교 대상이 삭제됐어요/);
      await guidance.waitFor();
      assert.equal(await selected(page, laptop), "false");
      await calculate(page);
      assert.equal(await save(page).count(), 0);
      await guidance.scrollIntoViewIfNeeded();
      await capture("N06-unassigned");
      await button(page, laptop).click();
      assert.equal(await repair(page).inputValue(), "10000");
      assert.equal(await replacement(page).inputValue(), "40000");
      await save(page).waitFor();
      await capture("N06-after-choosing");
      await saveQuote(page);
      await text(page, "저장한 비교 1건").waitFor();
      await page.reload({ waitUntil: "domcontentloaded" });
      await openList(page);
      await compareFromDetail(page, laptop);
      await text(page, "저장한 비교 1건").waitFor();
      await button(page, "이 비교 불러오기").click();
      assert.equal(await repair(page).inputValue(), "10000");
      return { target: laptop, repair: 10000, replacement: 40000, savedAfterReload: 1 };
    });
} finally {
  await writeFile(path.join(output, "results.json"), JSON.stringify({
    url: target.href, timestamp: new Date().toISOString(), browser: browser.version(),
    viewport: "1440×960, search also 393×800", cases, errors,
  }, null, 2));
  await browser.close();
}
assert.deepEqual(errors, []);
assert.deepEqual(cases.filter(c => c.status !== "PASS"), []);
