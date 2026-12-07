import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { launchBrowser, waitForPanelClose } from "./browser-runtime.mjs";

// An optional previous-version storageState must be synthetic and for this
// exact origin. The normal suite only uses empty, isolated browser contexts.
const origin = new URL(
  process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082",
).origin;
const out = path.resolve(
  process.env.CAREFOLIO_QA_OUTPUT ?? "qa/home-preview",
  new URL(origin).host.replaceAll(":", "-"),
);
const fixture = process.env.CAREFOLIO_SYNTHETIC_PROFILE;
const title = "가격·보증·A/S 미리보기";
const browser = await launchBrowser();
const report = {
  origin,
  browser: browser.version(),
  startedAt: new Date().toISOString(),
  mocks: false,
  cases: [],
};
const button = (p, name) => p.getByRole("button", { name, exact: true }).last();
const link = (p, name) => p.getByRole("link", { name, exact: true }).last();
const exact = (p, name) => p.getByText(name, { exact: true }).last();
const capture = (p, name) =>
  p.screenshot({ path: path.join(out, name + ".png") });
const hash = (obj) =>
  createHash("sha256").update(JSON.stringify(obj)).digest("hex");
const appRecord = (state) => {
  const record = state.origins
    .find((o) => o.origin === origin)
    ?.indexedDB?.find((d) => d.name === "carefolio-v1")
    ?.stores?.find((s) => s.name === "records")
    ?.records?.find((r) => r.key === "app");
  assert.ok(record, "Expected existing local app record");
  return record;
};
async function run(id, viewport, options, action) {
  const context = await browser.newContext({
    viewport,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    reducedMotion: "reduce",
    hasTouch: viewport.width < 500,
    ...options,
  });
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  const entry = { id, viewport, steps: [], pageErrors: errors, external: [] };
  report.cases.push(entry);
  try {
    assert.equal((await context.cookies()).length, 0);
    assert.equal(
      (await page.goto(origin, { waitUntil: "domcontentloaded" })).status(),
      200,
    );
    await page.getByRole("heading", { name: title, exact: true }).waitFor();
    entry.bundle = await page
      .locator("script[src*='/static/js/web/index-']")
      .first()
      .getAttribute("src");
    await action(context, page, entry);
    assert.deepEqual(errors, []);
    entry.status = "PASS";
  } catch (error) {
    entry.status = "FAIL";
    entry.failure = error.message;
    await capture(page, id + "-failure").catch(() => {});
    process.exitCode = 1;
  } finally {
    await context.close();
  }
  console.log(entry.status, id, entry.failure ?? entry.steps.join(" / "));
}
async function source(p, e, label, hostname, open, pathPart) {
  const a = link(p, label),
    url = new URL(await a.getAttribute("href"));
  assert.equal(url.protocol, "https:");
  assert.ok(hostname.test(url.hostname));
  assert.ok(url.pathname.includes(pathPart));
  const observation = { label, href: url.href };
  e.external.push(observation);
  if (open) {
    const [pop] = await Promise.all([
      p.waitForEvent("popup", { timeout: 20000 }),
      a.click(),
    ]);
    try {
      await pop
        .waitForLoadState("domcontentloaded", { timeout: 20000 })
        .catch(() => {});
      observation.landed = pop.url();
      observation.title = await pop.title().catch(() => null);
      const navigation = await pop
        .evaluate(
          () =>
            performance.getEntriesByType("navigation")[0]?.responseStatus ??
            null,
        )
        .catch(() => null);
      observation.http = navigation;
    } finally {
      await pop.close();
    }
  }
}
async function preview(context, p, e, openLinks) {
  const summary = button(p, "가격 예시 보기"),
    warranty = button(p, "보증 예시 보기"),
    service = button(p, "A/S 안내 보기");
  for (const b of [summary, warranty, service]) {
    assert.equal(await b.getAttribute("aria-expanded"), "false");
    const box = await b.boundingBox();
    assert.ok(box && box.x >= -1 && box.x + box.width <= e.viewport.width + 1);
    assert.ok(
      box.y >= -1 && box.y + box.height <= e.viewport.height + 1,
      `Whole ${await b.getAttribute("aria-label")} button must fit the initial viewport: ${JSON.stringify(box)}`,
    );
  }
  const activate = async (b, key) => {
    if (e.id === "desktop") {
      await b.focus();
      await b.press(key);
    } else await b.click();
  };
  assert.equal(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    true,
  );
  e.steps.push(
    "three home shortcuts in first viewport, no horizontal overflow",
  );
  await capture(p, e.id + "-home");
  await activate(summary, "Enter");
  assert.equal(await summary.getAttribute("aria-expanded"), "true");
  await p.getByText(/이어팁 4세트.*19,000원/).waitFor();
  await p.getByText(/Apple Store · 가격 확인 \d{4}-\d{2}-\d{2}/).waitFor();
  await exact(p, "예시 추천 판매가 70,000원").waitFor();
  await p.getByText(/계산 시연용 가상 금액/).waitFor();
  await source(
    p,
    e,
    "Apple Store에서 이어팁 가격 확인",
    /^(www\.)?apple\.com$/,
    openLinks,
    "/kr/shop/product/",
  );
  await button(p, "수리 견적 5만 원").click();
  await exact(p, "예시 추천 판매가 50,000원").waitFor();
  await button(p, "수리 견적 3만 원").click();
  await exact(p, "예시 추천 판매가 70,000원").waitFor();
  await capture(p, e.id + "-prices");
  e.steps.push(
    "dated KRW 19,000 source and hypothetical resale 70,000 → 50,000 → 70,000",
  );
  await activate(warranty, "Space");
  assert.equal(await warranty.getAttribute("aria-expanded"), "true");
  assert.equal(await summary.getAttribute("aria-expanded"), "false");
  await p.getByText(/가상 구매일 2026-05-24 · 제한 보증 1년/).waitFor();
  await exact(p, "예상 보증 만료일 2027-05-24").waitFor();
  await source(
    p,
    e,
    "로지텍 공식 보증 조건 보기",
    /^(www\.)?(logitech|logi)\.com$/,
    openLinks,
    "/",
  );
  e.steps.push("one-year estimate and official policy link");
  await activate(service, "Enter");
  assert.equal(await service.getAttribute("aria-expanded"), "true");
  assert.equal(await warranty.getAttribute("aria-expanded"), "false");
  await source(
    p,
    e,
    "로지텍 A/S 센터 위치·이용 안내",
    /^support\.logi\.com$/,
    openLinks,
    "/hc/ko/",
  );
  await capture(p, e.id + "-service");
  await activate(service, "Space");
  assert.equal(await service.getAttribute("aria-expanded"), "false");
  e.steps.push("official Korea center link, accessible expand/collapse");
}
async function seedCard(p, e) {
  await button(p, "AirPods Pro 2 상세 보기").click();
  await button(p, "제품 정보 조회").click();
  await button(p, "부품 가격 알아보기").click();
  const d = p.getByRole("dialog").last();
  await link(d, "AirPods Pro 2 이어팁 4세트").waitFor();
  await exact(d, "19,000원").waitFor();
  await d.getByText(/Apple Store · 가격 확인 \d{4}-\d{2}-\d{2}/).waitFor();
  await d
    .getByText(/AirPods Pro 2 · A3047/)
    .last()
    .waitFor();
  e.steps.push(
    "existing AirPods Pro 2 A3047 sample shows genuine second-gen tips, KRW 19,000 and date",
  );
  await capture(p, e.id + "-airpods");
  await p.goBack();
  await waitForPanelClose(p);
  await p.getByRole("heading", { name: title }).waitFor();
  e.steps.push("browser Back returns to dashboard");
}
async function registerAndRemoveSamples(p) {
  await button(p, "새 기기 등록하기").click();
  await button(p, "온라인 영수증 텍스트").click();
  await p
    .getByRole("textbox", { name: "온라인 영수증 내용", exact: true })
    .fill(
      "상품명: QA 보존 검증 키보드\n모델명: SYNTH-KB42\n구매일: 2026-02-14\n제조사: 기타\n결제 금액: 65000원",
    );
  await button(p, "정보 가져오고 확인하기").click();
  await button(p, "기기 등록하기").click();
  await waitForPanelClose(p);
  await button(p, "QA 보존 검증 키보드 상세 보기").waitFor();
  await button(p, "샘플 삭제").click();
  await button(p, "AirPods Pro 2 상세 보기").waitFor({ state: "detached" });
}
async function newlyRegistered(p, e) {
  for (const [name, model, matches] of [
    ["QA 2세대 에어팟", "AirPods Pro 2", true],
    ["QA 1세대 에어팟", "AirPods Pro (1세대) · A2084", false],
  ]) {
    await button(p, "새 기기 등록하기").click();
    await button(p, "온라인 영수증 텍스트").click();
    await p
      .getByRole("textbox", { name: "온라인 영수증 내용", exact: true })
      .fill(
        `상품명: ${name}\n모델명: ${model}\n제조사: Apple\n구매일: 2026-02-14\n결제 금액: 200000원`,
      );
    await button(p, "정보 가져오고 확인하기").click();
    await button(p, "기기 등록하기").click();
    await waitForPanelClose(p);
    await button(p, name + " 상세 보기").click();
    await button(p, "제품 정보 조회").click();
    await button(p, "부품 가격 알아보기").click();
    const d = p.getByRole("dialog").last();
    await exact(d, model).waitFor();
    if (matches) {
      await link(d, "AirPods Pro 2 이어팁 4세트").waitFor();
      await exact(d, "19,000원").waitFor();
    } else {
      await d
        .getByText(/국내 공식 판매처에서 확인한 부품 가격이 아직 없어요/)
        .waitFor();
      assert.equal(await link(d, "AirPods Pro 2 이어팁 4세트").count(), 0);
    }
    e.steps.push(
      matches
        ? "newly registered AirPods Pro 2 matches same genuine tips"
        : "registered first-generation AirPods do not inherit second-generation tips",
    );
    await p.goBack();
    await waitForPanelClose(p);
  }
}
try {
  await mkdir(out, { recursive: true });
  await Promise.all(
    [
      ["desktop", 1440, 960],
      ["mobile", 390, 844],
    ].map(([id, width, height]) =>
      run(id, { width, height }, {}, async (ctx, p, e) => {
        await preview(ctx, p, e, id === "desktop");
        await seedCard(p, e);
        if (id === "desktop") await newlyRegistered(p, e);
      }),
    ),
  );
  const old = fixture ? JSON.parse(await readFile(fixture, "utf8")) : undefined;
  if (old) {
    assert.deepEqual(old.cookies, []);
    assert.deepEqual(
      old.origins.map((x) => x.origin),
      [origin],
    );
  }
  await run(
    old ? "upgrade" : "returning",
    { width: 390, height: 844 },
    old ? { storageState: old } : {},
    async (ctx, p, e) => {
      if (!old) await registerAndRemoveSamples(p);
      await button(p, "QA 보존 검증 키보드 상세 보기").waitFor();
      assert.equal(await button(p, "AirPods Pro 2 상세 보기").count(), 0);
      const expected = hash(
        appRecord(old ?? (await ctx.storageState({ indexedDB: true }))),
      );
      assert.equal(
        hash(appRecord(await ctx.storageState({ indexedDB: true }))),
        expected,
      );
      await preview(ctx, p, e, false);
      await p.reload();
      await button(p, "QA 보존 검증 키보드 상세 보기").waitFor();
      assert.equal(await button(p, "AirPods Pro 2 상세 보기").count(), 0);
      await button(p, "QA 보존 검증 키보드 상세 보기").click();
      const d = p.getByRole("dialog").last();
      await d.getByText("SYNTH-KB42", { exact: true }).last().waitFor();
      await p.goBack();
      await waitForPanelClose(p);
      assert.equal(
        hash(appRecord(await ctx.storageState({ indexedDB: true }))),
        expected,
      );
      e.appRecordSHA256 = expected;
      e.steps.push(
        "all saved fields unchanged on open and after demo/reload/back; deleted samples remain absent",
      );
    },
  );
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  await writeFile(
    path.join(out, "summary.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}
