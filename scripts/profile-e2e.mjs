import { launchBrowser, waitForPanelClose } from "./browser-runtime.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const checks = [];
const errors = [];
const contexts = [];
const button = (page, name) =>
  page.getByRole("button", {
    name: name === "내 기기" ? /^내 기기(?: \d+)?$/ : name,
    exact: name !== "내 기기",
  });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
const saveProfile = (page) => button(page, "기기 상태·판매 준비 저장");
const capacity = (page) => field(page, "저장 용량 (GB, 선택)");
const battery = (page) => field(page, "배터리 성능 (%, 선택)");
const usage = (page) => field(page, "사용 목적 (선택)");
const issues = (page) => field(page, "고장·불편 사항 (선택)");

async function context() {
  const created = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  });
  created.on("page", (page) =>
    page.on("pageerror", (error) => errors.push(error.message)),
  );
  contexts.push(created);
  return created;
}
async function open(page) {
  await page.goto(origin);
  await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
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
async function details(page, name) {
  await page
    .getByRole("button", { name: `${name} 상세 보기`, exact: true })
    .click();
  await button(page, "상태·판매 준비").click();
  await capacity(page).waitFor();
}
async function check(name, action) {
  await action();
  checks.push(name);
  console.log("PASS", name);
}

try {
  await check(
    "unsaved condition, memo and quote survive tab changes, close and Back for that device only",
    async () => {
      const isolated = await context();
      const p = await isolated.newPage();
      const first = "iPhone 15 Pro";
      const other = "Galaxy Book4 Pro";
      const memo = "충전 단자를 움직이면 연결이 끊김";
      const defect = field(p, "하자 상세 (선택)");
      const quote = field(p, "확인한 수리 견적 (원, 선택)");
      const discard = button(p, "이 기기의 미저장 입력 버리기");
      async function expectDraft() {
        assert.equal(await defect.inputValue(), memo);
        assert.equal(await quote.inputValue(), "30000");
        assert.equal(await discard.isVisible(), true);
      }
      await open(p);
      const baseline = await stored(p);
      await details(p, first);
      await button(p, "일부 기능 이상").click();
      await defect.fill(memo);
      await quote.fill("30000");
      await button(p, "기기 · 보증 정보").click();
      await button(p, "상태·판매 준비").click();
      await expectDraft();
      await button(p, "닫기").click();
      await waitForPanelClose(p);
      await details(p, other);
      assert.equal(await discard.count(), 0);
      await button(p, "일부 기능 이상").click();
      assert.equal(await defect.inputValue(), "");
      assert.equal(await quote.inputValue(), "");
      await p.goBack();
      await waitForPanelClose(p);
      await details(p, first);
      await expectDraft();
      await p.goBack();
      await waitForPanelClose(p);
      await p.goForward();
      await button(p, "상태·판매 준비").click();
      await expectDraft();
      assert.deepEqual((await stored(p)).devices, baseline.devices);
      await saveProfile(p).click();
      await discard.waitFor({ state: "hidden" });
      assert.deepEqual(
        (await stored(p)).devices.find((d) => d.name === first).profile
          .resaleCondition,
        {
          level: "functional",
          details: memo,
          repairCostWon: 30000,
        },
      );
      await defect.fill("버릴 임시 메모");
      await discard.click();
      assert.equal(await defect.inputValue(), memo);
      assert.equal(await quote.inputValue(), "30000");
      assert.equal(await discard.count(), 0);
      await isolated.close();
    },
  );

  const main = await context();
  const page = await main.newPage();
  let name = "기기 상태 검증용 스마트폰";
  await open(page);
  await button(page, "기기 등록").first().click();
  await button(page, "직접 입력").click();
  await button(page, "제품 정보 입력하기").click();
  await field(page, "내 기기 이름").fill(name);
  await button(page, "모델명·모델번호 추가 (선택)").click();
  await field(page, "모델명·모델번호").fill("iPhone 15 Pro");
  await field(page, "구매일").fill("2026-09-10");
  await field(page, "구매 금액 (원)").fill("500000");
  await button(page, "기기 등록하기").click();
  await button(page, "기기 등록하기").waitFor({ state: "hidden" });
  await details(page, name);
  const baseline = await stored(page);

  await check(
    "invalid capacity and battery cannot write a profile",
    async () => {
      await page
        .getByText("기기 상태 기록을 아직 저장하지 않았어요.", { exact: true })
        .waitFor();
      await capacity(page).fill("0");
      await saveProfile(page).click();
      await page.getByText(/용량은 1~16,384GB/).waitFor();
      assert.deepEqual(await stored(page), baseline);
      await capacity(page).fill("256");
      await battery(page).fill("101");
      await saveProfile(page).click();
      await page.getByText(/용량은 1~16,384GB/).waitFor();
      assert.deepEqual(await stored(page), baseline);
    },
  );

  let expectedProfile;
  await check(
    "explicit save stores optional state and selected preparation steps",
    async () => {
      await battery(page).fill("87.5");
      await button(page, "사용감 있음").click();
      await usage(page).fill("강의와 통화");
      await issues(page).fill("충전 단자가 가끔 느슨함");
      await page
        .getByRole("checkbox", {
          name: "사진·연락처 등 필요한 정보를 백업하고 복원 가능 여부 확인",
          exact: true,
        })
        .click();
      const backupStep =
        "사진·연락처 등 필요한 정보를 백업하고 복원 가능 여부 확인";
      await page
        .getByRole("checkbox", { name: backupStep, exact: true, checked: true })
        .waitFor({ timeout: 3000 });
      await page
        .getByRole("checkbox", { name: backupStep, exact: true })
        .focus();
      await page.keyboard.press("Space");
      await page
        .getByRole("checkbox", {
          name: backupStep,
          exact: true,
          checked: false,
        })
        .waitFor({ timeout: 3000 });
      await page.keyboard.press("Space");
      await page
        .getByRole("checkbox", { name: backupStep, exact: true, checked: true })
        .waitFor({ timeout: 3000 });
      await page
        .getByRole("checkbox", {
          name: "제품 상태 사진·구매 증빙·수리 이력 정리",
          exact: true,
        })
        .click();
      await page
        .getByText("변경한 내용은 아직 저장하지 않았어요.", { exact: true })
        .waitFor();
      assert.deepEqual(await stored(page), baseline);
      await saveProfile(page).click();
      await page
        .getByText("기기 상태와 판매 준비 기록을 저장했어요.", { exact: true })
        .waitFor();
      expectedProfile = (await stored(page)).devices.find(
        (d) => d.name === name,
      ).profile;
      assert.equal(expectedProfile.storageGB, 256);
      assert.equal(expectedProfile.batteryHealth, 87.5);
      assert.equal(expectedProfile.grade, "fair");
      assert.equal(expectedProfile.usage, "강의와 통화");
      assert.equal(expectedProfile.issues, "충전 단자가 가끔 느슨함");
      assert.equal(expectedProfile.inputMethod, "manual");
      assert.match(expectedProfile.checkedAt, /^\d{4}-\d{2}-\d{2}$/);
      assert.deepEqual(expectedProfile.preparation, ["backup", "records"]);
      await mkdir("qa", { recursive: true });
      await page.screenshot({ path: "qa/profile-desktop.png", fullPage: true });
    },
  );

  await check(
    "profile survives reload and editing the main device name",
    async () => {
      await page.reload();
      await page
        .getByText("내 기기를 위한 작은 습관", { exact: true })
        .waitFor();
      await details(page, name);
      assert.equal(await capacity(page).inputValue(), "256");
      assert.equal(await battery(page).inputValue(), "87.5");
      assert.equal(await usage(page).inputValue(), "강의와 통화");
      assert.equal(await issues(page).inputValue(), "충전 단자가 가끔 느슨함");
      assert.deepEqual(
        (await stored(page)).devices.find((d) => d.name === name).profile
          .preparation,
        ["backup", "records"],
      );
      await button(page, "기기 · 보증 정보").click();
      await button(page, "기기 정보 수정").click();
      name = "이름을 수정한 상태 검증 기기";
      await field(page, "내 기기 이름").fill(name);
      await button(page, "수정 내용 저장").click();
      await button(page, "수정 내용 저장").waitFor({ state: "hidden" });
      assert.deepEqual(
        (await stored(page)).devices.find((d) => d.name === name).profile,
        expectedProfile,
      );
      await details(page, name);
      assert.equal(await capacity(page).inputValue(), "256");
      await button(page, "닫기").click();
    },
  );

  let backup;
  await check(
    "JSON export includes profile, date and preparation state",
    async () => {
      await button(page, "설정").click();
      const downloading = page.waitForEvent("download");
      await button(page, "백업 파일 내보내기").click();
      backup = await readFile(await (await downloading).path());
      assert.deepEqual(
        JSON.parse(backup.toString()).devices.find((d) => d.name === name)
          .profile,
        expectedProfile,
      );
    },
  );
  await check(
    "fresh browser storage restores the full profile from JSON backup",
    async () => {
      const clean = await context();
      const restored = await clean.newPage();
      await open(restored);
      await button(restored, "설정").click();
      const choosing = restored.waitForEvent("filechooser");
      await button(restored, "백업 파일 가져오기").click();
      await (
        await choosing
      ).setFiles({
        name: "profile-backup.json",
        mimeType: "application/json",
        buffer: backup,
      });
      await button(restored, "전체 교체").click();
      const consent = restored.getByRole("switch", {
        name: "삭제·덮어쓸 기록 확인",
      });
      if (await consent.count()) await consent.click();
      await button(restored, "복원하기").click();
      await restored
        .getByText("백업 파일로 복원할까요?", { exact: true })
        .waitFor({ state: "hidden" });
      assert.deepEqual(
        (await stored(restored)).devices.find((d) => d.name === name).profile,
        expectedProfile,
      );
      await button(restored, "내 기기").click();
      await details(restored, name);
      assert.equal(await battery(restored).inputValue(), "87.5");
      assert.deepEqual(
        (await stored(restored)).devices.find((d) => d.name === name).profile
          .preparation,
        ["backup", "records"],
      );
    },
  );

  await check(
    "storage conflict preserves the unsaved profile draft and the winning record",
    async () => {
      await button(page, "내 기기").click();
      await details(page, name);
      const stale = await main.newPage();
      await open(stale);
      await details(stale, name);
      await usage(stale).fill("충돌 후에도 남아야 하는 초안");
      await usage(page).fill("먼저 저장한 사용 목적");
      await saveProfile(page).click();
      await page
        .getByText("기기 상태와 판매 준비 기록을 저장했어요.", { exact: true })
        .waitFor();
      await saveProfile(stale).click();
      await stale.getByText(/다른 탭에서 기록이 변경되어/).waitFor();
      assert.equal(
        await usage(stale).inputValue(),
        "충돌 후에도 남아야 하는 초안",
      );
      assert.equal(
        (await stored(stale)).devices.find((d) => d.name === name).profile
          .usage,
        "먼저 저장한 사용 목적",
      );
      assert.equal(await saveProfile(stale).isEnabled(), true);
    },
  );
  assert.deepEqual(errors, []);
  console.log("PASS no uncaught profile runtime errors");
  checks.push("no uncaught profile runtime errors");
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/profile-verification.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
} finally {
  await Promise.allSettled(contexts.map((context) => context.close()));
  await browser.close();
}
