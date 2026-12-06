import { launchBrowser, waitForPanelClose } from "./browser-runtime.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const errors = [];
const checks = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });

async function isolated(action) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(origin);
    await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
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
async function directForm(page, name) {
  await button(page, "기기 등록").first().click();
  await button(page, "직접 입력").click();
  await button(page, "제품 정보 입력하기").click();
  await field(page, "내 기기 이름").fill(name);
  await button(page, "모델명·모델번호 추가 (선택)").click();
  await field(page, "모델명·모델번호").fill("iPhone 15 Pro");
}
async function saveRegistration(page) {
  await button(page, "기기 등록하기").click();
  await waitForPanelClose(page);
}
async function openDetails(page, name) {
  await page
    .getByRole("button", { name: `${name} 상세 보기`, exact: true })
    .click();
  await button(page, "기기 정보 수정").waitFor();
}
async function confirmBodyWarranty(page, expiry = "2030-01-01") {
  await button(page, "만료일 수정").click();
  await field(page, "본체 보증 시작일").fill("2026-01-01");
  await field(page, "본체 보증 만료일").fill(expiry);
  await button(page, "제조사에서 직접 확인").click();
  await button(page, "만료일 저장").click();
  await field(page, "본체 보증 만료일").waitFor({ state: "hidden" });
}

try {
  let exportedUnknown;
  await check(
    "a device can be registered with just a display name for its identity and a model can be added from its details later",
    async (page) => {
      const name = "작업실에서 쓰는 키보드";
      const model = "KB-WORK-01";
      await button(page, "새 기기 등록하기").click();
      await button(page, "직접 입력").click();
      await button(page, "제품 정보 입력하기").click();
      await field(page, "내 기기 이름").fill(name);
      assert.equal(await field(page, "모델명·모델번호").count(), 0);
      await button(page, "구매일 모름").click();
      await button(page, "구매 금액 모름").click();
      await saveRegistration(page);
      await page.setViewportSize({ width: 360, height: 740 });
      await page.reload();
      await openDetails(page, name);
      const before = (await stored(page)).devices.find((d) => d.name === name);
      assert.equal(before.model, "");
      await button(page, "모델명 추가").click();
      await page
        .getByRole("dialog", { name: "기기 정보 수정", exact: true })
        .waitFor();
      assert.ok(
        await field(page, "모델명·모델번호").evaluate(
          (input) => document.activeElement === input,
        ),
        "opening model entry from device details focuses the model textbox",
      );
      assert.equal(await field(page, "내 기기 이름").inputValue(), name);
      await field(page, "모델명·모델번호").fill("저장하지 않은 모델");
      await button(page, "닫기").click();
      const detail = page.getByRole("dialog", { name, exact: true });
      await detail
        .getByRole("button", { name: "모델명 추가", exact: true })
        .click();
      assert.equal(await field(page, "모델명·모델번호").inputValue(), "");
      await field(page, "모델명·모델번호").fill(model);
      await button(page, "수정 내용 저장").click();
      await detail.getByText(model, { exact: true }).waitFor();
      await page.reload();
      await openDetails(page, name);
      await detail.getByText(model, { exact: true }).waitFor();
      assert.equal(await button(page, "모델명 추가").count(), 0);
      const after = (await stored(page)).devices.find((d) => d.id === before.id);
      assert.equal(after.name, name);
      assert.equal(after.model, model);
    },
  );
  await check(
    "a product label with a name and serial number but no model leaves model entry collapsed",
    async (page) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await button(page, "새 기기 등록하기").click();
      await button(page, "제품 라벨").click();
      await field(page, "제품 라벨 내용").fill(
        "제품명: 작업용 헤드셋\n일련번호: SERIAL-WORK-01",
      );
      await button(page, "라벨 내용 가져오고 확인하기").click();
      assert.equal(
        await field(page, "내 기기 이름").inputValue(),
        "작업용 헤드셋",
      );
      assert.equal(
        await field(page, "일련번호 (선택)").inputValue(),
        "SERIAL-WORK-01",
      );
      assert.equal(await field(page, "모델명·모델번호").count(), 0);
      await button(page, "모델명·모델번호 추가 (선택)").click();
      assert.equal(await field(page, "모델명·모델번호").inputValue(), "");
    },
  );
  await check(
    "unknown purchase values persist, display distinctly, and export with explicit flags",
    async (page) => {
      const name = "구매 정보를 모르는 기기";
      await directForm(page, name);
      await button(page, "구매일 모름").click();
      await button(page, "구매 금액 모름").click();
      assert.equal(await field(page, "구매일").count(), 0);
      assert.equal(await field(page, "구매 금액 (원)").count(), 0);
      await saveRegistration(page);
      let device = (await stored(page)).devices.find((d) => d.name === name);
      assert.equal(device.purchaseDateUnknown, true);
      assert.equal(device.purchasePriceUnknown, true);
      assert.equal(device.purchaseDate, "");
      assert.equal(device.price, 0);
      assert.ok(
        device.warranty.every((w) => w.state === "needs-check" && !w.expiry),
      );
      await page.reload();
      await page
        .getByText("내 기기를 위한 작은 습관", { exact: true })
        .waitFor();
      await openDetails(page, name);
      assert.equal(
        await page.getByText("알 수 없음", { exact: true }).count(),
        2,
      );
      await mkdir("qa", { recursive: true });
      await page.screenshot({
        path: "qa/phase2-unknown-details.png",
        fullPage: true,
      });
      await button(page, "닫기").click();
      await button(page, "설정").click();
      const downloading = page.waitForEvent("download");
      await button(page, "백업 파일 내보내기").click();
      const download = await downloading;
      exportedUnknown = await readFile(await download.path());
      device = JSON.parse(exportedUnknown.toString()).devices.find(
        (d) => d.name === name,
      );
      assert.equal(device.purchaseDateUnknown, true);
      assert.equal(device.purchasePriceUnknown, true);
    },
  );
  await check(
    "unknown-value JSON backup restores in an isolated browser storage",
    async (page) => {
      await button(page, "설정").click();
      const choosing = page.waitForEvent("filechooser");
      await button(page, "백업 파일 가져오기").click();
      await (
        await choosing
      ).setFiles({
        name: "unknown-backup.json",
        mimeType: "application/json",
        buffer: exportedUnknown,
      });
      await button(page, "전체 교체").click();
      const consent = page.getByRole("switch", {
        name: "삭제·덮어쓸 기록 확인",
      });
      if (await consent.count()) await consent.click();
      await button(page, "복원하기").click();
      await page
        .getByText("백업 파일로 복원할까요?", { exact: true })
        .waitFor({ state: "hidden" });
      const device = (await stored(page)).devices.find(
        (d) => d.name === "구매 정보를 모르는 기기",
      );
      assert.equal(device.purchaseDateUnknown, true);
      assert.equal(device.purchasePriceUnknown, true);
      assert.equal(device.purchaseDate, "");
      assert.equal(device.price, 0);
    },
  );
  await check(
    "product label supplies identity only and remains insufficient purchase proof after warranty confirmation",
    async (page) => {
      const name = "라벨로 등록한 노트북";
      await button(page, "기기 등록").first().click();
      await button(page, "제품 라벨").click();
      await field(page, "제품 라벨 내용").fill(
        `제품명: ${name}\n모델명: LABEL-NOTEBOOK-001\n일련번호: SERIAL-LABEL-001\n제조일: 2026.01.01\n구매일: 2026.02.02\n합계: 1,000,000원`,
      );
      await button(page, "라벨 내용 가져오고 확인하기").click();
      assert.equal(await field(page, "내 기기 이름").inputValue(), name);
      assert.equal(
        await field(page, "모델명·모델번호").inputValue(),
        "LABEL-NOTEBOOK-001",
      );
      assert.equal(
        await field(page, "일련번호 (선택)").inputValue(),
        "SERIAL-LABEL-001",
      );
      assert.equal(await field(page, "구매일").inputValue(), "");
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "");
      assert.equal(await field(page, "구매처").inputValue(), "");
      await button(page, "구매일 모름").click();
      await button(page, "구매 금액 모름").click();
      await saveRegistration(page);
      assert.equal(
        (await stored(page)).devices.find((d) => d.name === name).receipt.kind,
        "label",
      );
      await openDetails(page, name);
      await confirmBodyWarranty(page);
      await button(page, "닫기").click();
      const action = page.getByRole("button", {
        name: `관리할 일: ${name} · 구매 증빙을 보관해 주세요`,
        exact: true,
      });
      await action.waitFor();
      await action.click();
      await button(page, "영수증 내용 수정").waitFor();
      const device = (await stored(page)).devices.find((d) => d.name === name);
      assert.equal(device.receipt.kind, "label");
      assert.equal(device.warranty[0].state, "confirmed");
    },
  );
  await check(
    "replacing extracted text clears stale candidates before a multi-product review",
    async (page) => {
      await button(page, "기기 등록").first().click();
      await button(page, "온라인 영수증 텍스트").click();
      await field(page, "온라인 영수증 내용").fill(
        "상품명: 첫 번째 기기\n모델명: FIRST-MODEL\n일련번호: FIRST-SERIAL\n구매일: 2026.01.01\n합계: 500,000원",
      );
      await button(page, "정보 가져오고 확인하기").click();
      assert.equal(await field(page, "내 기기 이름").inputValue(), "첫 번째 기기");
      assert.equal(
        await field(page, "모델명·모델번호").inputValue(),
        "FIRST-MODEL",
      );
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "500000");
      await button(page, "영수증 단계로").click();
      await field(page, "온라인 영수증 내용").fill(
        "상품명: 새 기기\n상품명: 별도 액세서리\n합계: 900,000원",
      );
      await button(page, "정보 가져오고 확인하기").click();
      await field(page, "내 기기 이름").waitFor();
      assert.equal(await field(page, "모델명·모델번호").count(), 0);
      await button(page, "모델명·모델번호 추가 (선택)").click();
      for (const label of [
        "내 기기 이름",
        "모델명·모델번호",
        "일련번호 (선택)",
        "구매일",
        "구매 금액 (원)",
      ])
        assert.equal(await field(page, label).inputValue(), "", label);
      await button(page, "닫기").click();
      assert.equal(
        (await stored(page)).devices.some(
          (device) => device.name === "첫 번째 기기",
        ),
        false,
      );
    },
  );
  await check(
    "model changes preserve historical official evidence and require explicit reconfirmation",
    async (page) => {
      const name = "공식 보증을 확인한 기기";
      await directForm(page, name);
      await field(page, "구매일").fill("2026-01-01");
      await field(page, "구매 금액 (원)").fill("500000");
      await saveRegistration(page);
      await openDetails(page, name);
      await confirmBodyWarranty(page);
      const official = (await stored(page)).devices
        .find((d) => d.name === name)
        .warranty.find((w) => w.item === "본체");
      assert.equal(official.state, "confirmed");
      await button(page, "기기 정보 수정").click();
      await field(page, "모델명·모델번호").fill("iPhone 16 Pro");
      await button(page, "수정 내용 저장").click();
      await waitForPanelClose(page);
      let updated = (await stored(page)).devices
        .find((d) => d.name === name)
        .warranty.find((w) => w.item === "본체");
      assert.equal(updated.state, "needs-check");
      assert.equal(updated.reconfirmationRequired, true);
      for (const key of ["expiry", "start", "source", "checkedAt"])
        assert.equal(updated[key], official[key], key);
      await openDetails(page, name);
      await page
        .getByText(/이전 확인 날짜/)
        .first()
        .waitFor();
      await confirmBodyWarranty(page, "2030-02-01");
      updated = (await stored(page)).devices
        .find((d) => d.name === name)
        .warranty.find((w) => w.item === "본체");
      assert.equal(updated.state, "confirmed");
      assert.equal(Boolean(updated.reconfirmationRequired), false);
      assert.equal(updated.expiry, "2030-02-01");
      await button(page, "닫기").click();
      await waitForPanelClose(page);
      await page.reload();
      await page
        .getByText("내 기기를 위한 작은 습관", { exact: true })
        .waitFor();
      updated = (await stored(page)).devices
        .find((d) => d.name === name)
        .warranty.find((w) => w.item === "본체");
      assert.equal(updated.state, "confirmed");
      assert.equal(updated.expiry, "2030-02-01");
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/phase2-verification.json",
    JSON.stringify(
      { checks, errors, checkedAt: new Date().toISOString() },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
