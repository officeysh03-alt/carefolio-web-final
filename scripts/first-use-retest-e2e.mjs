import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { launchBrowser } from "./browser-runtime.mjs";

// Run from the project root against either the built local preview or Netlify.
// CAREFOLIO_TEST_URL selects the site. CAREFOLIO_QA_OUTPUT selects the evidence root.
const origin = new URL(
  process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082",
).origin;
const local = ["localhost", "127.0.0.1", "[::1]"].includes(
  new URL(origin).hostname,
);
const out = path.resolve(
  process.env.CAREFOLIO_QA_OUTPUT ?? "qa/first-use-retest-20261207",
  new URL(origin).host.replaceAll(":", "-"),
);
const browser = await launchBrowser();
const product = "로지텍 MX Keys S 무선 키보드";
const nickname = "집에서 쓰는 키보드";
const sampleTitle = "가격·보증·A/S 미리보기";
const sampleToggle = "A/S 안내 보기";
const registerOwn = "내 기기 등록하고 A/S 확인하기";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (scope, name) =>
  scope.getByRole("textbox", { name, exact: true });
const service = (scope) =>
  scope.getByRole("link", {
    name: "로지텍 A/S 센터 위치·이용 안내",
    exact: true,
  });
const receipt = (split) =>
  [
    "네이버페이 구매 영수증",
    "상품명" + (split ? "\n" : ": ") + product,
    "모델명: MX Keys S",
    "제조사: Logitech",
    "구매일: 2026-09-15",
    "결제 금액: 149,000원",
  ].join("\n");
const report = {
  origin,
  startedAt: new Date().toISOString(),
  browser: browser.version(),
  mocks: false,
  externalPages: local
    ? "Not visited by the local suite"
    : "Manufacturer page loaded and center list read",
  expected: {
    product,
    model: "MX Keys S",
    category: "키보드",
    brand: "Logitech",
    purchaseDate: "2026-09-15",
    expiry: "2027-09-15",
    amount: 149000,
  },
  cases: [],
};

async function geometry(locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const middle = document.elementFromPoint(
      r.left + r.width / 2,
      r.top + r.height / 2,
    );
    return {
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
      centerVisible: Boolean(middle && el.contains(middle)),
      label: el.getAttribute("aria-label") || el.innerText,
    };
  });
}

async function manufacturer(page, control, row, dir, id) {
  const label =
    (await control.getAttribute("aria-label")) || (await control.innerText());
  const href = new URL(await control.getAttribute("href"));
  assert.equal(href.protocol, "https:");
  assert.equal(href.hostname, "support.logi.com");
  assert.match(href.pathname, /\/hc\/ko\/articles\/360023351173/);
  assert.equal(await control.getAttribute("target"), "_blank");
  if (local) {
    row.external.push({
      id,
      label,
      href: href.href,
      checked: "URL and new-tab target; remote site not opened",
    });
    return;
  }
  const [pop] = await Promise.all([
    page.waitForEvent("popup", { timeout: 18000 }),
    control.click(),
  ]);
  try {
    // The manufacturer can replace the document once to apply the ko locale.
    // Re-invoke the DOM observations on that new document; do not re-click the app.
    for (let attempt = 0; ; attempt++) {
      try {
        await inspectManufacturer(pop, row, dir, id, label);
        break;
      } catch (error) {
        if (
          attempt >= 2 ||
          !/not attached|context was destroyed|because of a navigation|frame was detached/i.test(
            error.message,
          )
        )
          throw error;
      }
    }
  } finally {
    await pop.close();
  }
}

async function inspectManufacturer(pop, row, dir, id, label) {
  await pop.waitForLoadState("domcontentloaded", { timeout: 45000 });
  await pop.waitForURL(
    (url) =>
      url.hostname === "support.logi.com" &&
      url.pathname.includes("/hc/ko/articles/360023351173"),
    { waitUntil: "domcontentloaded", timeout: 20000 },
  );
  const url = new URL(pop.url());
  assert.equal(url.protocol, "https:");
  assert.equal(url.hostname, "support.logi.com");
  assert.match(url.pathname, /\/hc\/ko\/articles\/360023351173/);
  await pop
    .getByRole("heading", { name: /내방센터 정보.*한국/ })
    .first()
    .waitFor({ timeout: 20000 });
  const center = pop.getByText(/신도림센터/).first();
  await center.waitFor({ timeout: 20000 });
  const title = await pop.title();
  assert.match(title, /내방센터 정보.*한국/);
  await center.scrollIntoViewIfNeeded();
  await pop.screenshot({ path: path.join(dir, id + ".png") });
  row.external.push({
    id,
    label,
    url: url.href,
    title,
    center: "신도림센터",
    screenshot: id + ".png",
  });
}

async function run(viewportName, viewport, split) {
  const mobile = viewportName === "mobile";
  const id = viewportName + (split ? "-split" : "-single");
  const dir = path.join(out, id);
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({
    viewport,
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const dlg = page.getByRole("dialog").last();
  const row = {
    id,
    viewport,
    split,
    receipt: receipt(split),
    startedAt: new Date().toISOString(),
    steps: [],
    external: [],
    pageErrors: [],
  };
  const click = (el) => (mobile ? el.tap() : el.click());
  const save = async (id, locators = {}, scope = dlg) => {
    const screen = {
      id,
      file: id + ".png",
      at: new Date().toISOString(),
      controls: {},
    };
    for (const [key, el] of Object.entries(locators))
      screen.controls[key] = await geometry(el);
    screen.text = (await scope.innerText()).slice(0, 7000);
    await page.screenshot({ path: path.join(dir, screen.file) });
    row.steps.push(screen);
    return screen;
  };
  report.cases.push(row);
  page.on("pageerror", (e) => row.pageErrors.push(e.message));
  try {
    const state = await context.storageState();
    assert.deepEqual(state, { cookies: [], origins: [] });
    row.initialStorage = state;
    row.http = (
      await page.goto(origin, { waitUntil: "domcontentloaded" })
    ).status();
    assert.equal(row.http, 200);
    await page
      .getByRole("heading", { name: sampleTitle, exact: true })
      .waitFor();
    await page.evaluate(() => document.fonts.ready);
    row.bundle = await page
      .locator("script[src*='/static/js/web/index-']")
      .first()
      .getAttribute("src");
    await click(button(page, sampleToggle));
    const own = button(page, registerOwn);
    await own.waitFor();
    const home = await save(
      "01-sample",
      { register: own, sampleSource: service(page) },
      page.locator("body"),
    );
    assert.ok(
      home.controls.register.centerVisible,
      "Sample registration action should be on screen before scrolling",
    );
    assert.match(home.text, /새 탭/);
    await click(own);
    await click(button(dlg, "온라인 영수증 텍스트"));
    await field(dlg, "온라인 영수증 내용").fill(row.receipt);
    await click(button(dlg, "정보 가져오고 확인하기"));
    row.parsed = {
      name: await field(dlg, "내 기기 이름").inputValue(),
      model: await field(dlg, "모델명·모델번호").inputValue(),
      date: await field(dlg, "구매일").inputValue(),
      amount: await field(dlg, "구매 금액 (원)").inputValue(),
      keyboard: await button(dlg, "키보드").getAttribute("aria-pressed"),
      logitech: await button(dlg, "Logitech").getAttribute("aria-pressed"),
    };
    assert.deepEqual(row.parsed, {
      name: product,
      model: "MX Keys S",
      date: "2026-09-15",
      amount: "149000",
      keyboard: "true",
      logitech: "true",
    });
    await save("02-confirm");
    // The user changes ONLY their preferred device name, never the inferred type.
    await field(dlg, "내 기기 이름").fill(nickname);
    await click(button(dlg, "기기 등록하기"));
    await goToNewDetail(page, dlg, row, save, click);
    const directService = service(dlg);
    const detail = await save("04-detail", { directService });
    assert.ok(
      detail.controls.directService.centerVisible,
      "The default detail should visibly offer the service center",
    );
    assert.match(detail.text, /Logitech · 키보드/);
    assert.match(detail.text, /2027\.09\.15/);
    assert.ok(detail.text.includes(nickname));
    assert.ok(detail.text.includes("MX Keys S"));
    await manufacturer(page, directService, row, dir, "05-center-shortcut");
    assert.ok(
      (await dlg.innerText()).includes(nickname),
      "Original detail preserved after opening manufacturer tab",
    );
    await click(button(dlg, "제품 정보 조회"));
    await click(button(dlg, "A/S 알아보기"));
    const official = service(dlg);
    await official.waitFor();
    const policy = dlg.getByText(/구매일 기준 예상 만료일 2027-09-15/);
    await policy.waitFor({ timeout: 25000 });
    await official.scrollIntoViewIfNeeded();
    const serviceView = await save("06-service", { official });
    assert.match(serviceView.text, /제한 보증 1년/);
    await manufacturer(page, official, row, dir, "07-center-research");
    await click(button(dlg, "닫기"));
    await dlg.waitFor({ state: "hidden" });
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    const card = button(page, nickname + " 상세 보기");
    await card.waitFor();
    assert.equal(await card.count(), 1);
    await click(card);
    const reloaded = await save("08-after-reload", {
      directService: service(dlg),
    });
    assert.ok(
      reloaded.text.includes(nickname) && reloaded.text.includes("2027.09.15"),
    );
    assert.deepEqual(row.pageErrors, []);
    row.result = "PASS";
  } catch (e) {
    row.result = "FAIL";
    row.error = e.message;
    await page
      .screenshot({ path: path.join(dir, "failure.png") })
      .catch(() => {});
    process.exitCode = 1;
  } finally {
    row.finishedAt = new Date().toISOString();
    await writeFile(
      path.join(dir, "result.json"),
      JSON.stringify(row, null, 2),
    );
    await context.close();
  }
  console.log(id, row.result, row.error ?? "");
}

async function goToNewDetail(page, dlg, row, save, click) {
  const inDetail = button(dlg, "기기 · 보증 정보");
  const direct = button(page, "등록한 기기 상세 보기");
  await inDetail.or(direct).first().waitFor();
  if (await inDetail.count()) {
    row.saveNavigation = "detail opens directly";
    return;
  }
  const observed = await save(
    "03-saved",
    { open: direct },
    page.locator("body"),
  );
  assert.ok(
    observed.controls.open.centerVisible,
    "Newly registered device detail must be one visible click away",
  );
  row.saveNavigation = observed.controls.open.label;
  await click(direct);
  await inDetail.waitFor();
}

try {
  for (const [label, size] of [
    ["desktop", { width: 1440, height: 900 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    for (const split of [true, false]) await run(label, size, split);
  }
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(
    path.join(out, "result.json"),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
