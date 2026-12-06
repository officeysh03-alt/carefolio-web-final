import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { launchBrowser, waitForPanelClose } from "./browser-runtime.mjs";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const prompt = "입력중이던 정보가 있습니다. 불러오시겠습니까?";
const checks = [];
const errors = [];
const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
const open = (page) => button(page, "기기 등록").click();

async function restore(page) {
  await open(page);
  await page.getByText(prompt, { exact: true }).waitFor();
  assert.equal(await field(page, "내 기기 이름").count(), 0);
  await button(page, "불러오기").click();
}

async function manual(page) {
  await button(page, "직접 입력").click();
  await button(page, "제품 정보 입력하기").click();
}

async function check(name, action) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 980 },
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(origin);
    await button(page, "새 기기 등록하기").waitFor();
    await action(page);
    checks.push(name);
    console.log("PASS", name);
  } catch (error) {
    const page = context.pages().at(-1);
    if (page)
      console.error(
        "FAIL",
        name,
        await page
          .getByRole("dialog")
          .evaluateAll((dialogs) =>
            dialogs.map((dialog) => dialog.getAttribute("aria-label")),
          ),
      );
    throw error;
  } finally {
    await context.close();
  }
}

try {
  await check(
    "untouched form opens fresh; close button preserves incomplete fields only with consent",
    async (page) => {
      await open(page);
      await manual(page);
      await button(page, "닫기").click();
      await open(page);
      await manual(page);
      const name = "임시 저장 검사 키보드";
      await field(page, "내 기기 이름").fill(name);
      await button(page, "모델명·모델번호 추가 (선택)").click();
      await field(page, "모델명·모델번호").fill("DRAFT-KB-1");
      await field(page, "구매일").fill("2024-0");
      await field(page, "구매처").fill("시연 매장");
      await field(page, "구매 국가").fill("일본");
      await button(page, "구매 금액 모름").click();
      await button(page, "중고 제품").click();
      await button(page, "닫기").click();
      await open(page);
      await page.getByText(prompt, { exact: true }).waitFor();
      const offer = page.getByRole("dialog", {
        name: "새 기기 등록",
        exact: true,
      });
      await offer.waitFor();
      for (const key of ["Tab", "Tab", "Tab", "Shift+Tab"]) {
        await page.keyboard.press(key);
        assert.ok(
          await offer.evaluate((dialog) =>
            dialog.contains(document.activeElement),
          ),
        );
      }
      await page.keyboard.press("Escape");
      await offer.waitFor({ state: "hidden" });
      assert.ok(
        await button(page, "기기 등록").evaluate(
          (opener) => opener === document.activeElement,
        ),
      );
      await restore(page);
      assert.equal(await field(page, "내 기기 이름").inputValue(), name);
      assert.equal(
        await field(page, "모델명·모델번호").inputValue(),
        "DRAFT-KB-1",
      );
      assert.equal(await field(page, "구매일").inputValue(), "2024-0");
      assert.equal(await field(page, "구매처").inputValue(), "시연 매장");
      assert.equal(await field(page, "구매 국가").inputValue(), "일본");
      assert.equal(await field(page, "구매 금액 (원)").count(), 0);
      assert.equal(
        await button(page, "중고 제품").getAttribute("aria-pressed"),
        "true",
      );
      await button(page, "구매일 모름").click();
      await button(page, "기기 등록하기").click();
      await button(page, name + " 상세 보기").waitFor();
      await waitForPanelClose(page);
      await page.reload();
      await open(page);
      await button(page, "직접 입력").waitFor();
      assert.equal(await page.getByText(prompt, { exact: true }).count(), 0);
    },
  );

  await check(
    "browser Back keeps the original order; existing-device edits do not restore or replace it; discard clears it",
    async (page) => {
      await open(page);
      await button(page, "온라인 영수증 텍스트").click();
      const source =
        "상품명: 가상 헤드셋\n구매일: 2024-03-04\n결제 금액: 45,000원";
      await field(page, "온라인 영수증 내용").fill(source);
      await page.goBack();
      await button(page, "iPhone 15 Pro 상세 보기").click();
      await button(page, "기기 정보 수정").click();
      assert.equal(await field(page, "내 기기 이름").inputValue(), "iPhone 15 Pro");
      assert.equal(await page.getByText(prompt, { exact: true }).count(), 0);
      await field(page, "내 기기 이름").fill("저장하지 않은 기존 기기 수정");
      await button(page, "닫기").click();
      await restore(page);
      assert.equal(
        await field(page, "온라인 영수증 내용").inputValue(),
        source,
      );
      await button(page, "정보 가져오고 확인하기").click();
      assert.equal(await field(page, "내 기기 이름").inputValue(), "가상 헤드셋");
      const dialog = page.getByRole("dialog", {
        name: "새 기기 등록",
        exact: true,
      });
      await dialog.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await open(page);
      await page.getByText(prompt, { exact: true }).waitFor();
      await button(page, "새로 작성").click();
      await manual(page);
      assert.equal(await field(page, "내 기기 이름").inputValue(), "");
      await button(page, "닫기").click();
      await waitForPanelClose(page);
      await page.reload();
      await open(page);
      await button(page, "직접 입력").waitFor();
      assert.equal(await page.getByText(prompt, { exact: true }).count(), 0);
    },
  );

  await check(
    "a rejected registration write retains the draft after reloading and permits a successful retry",
    async (page) => {
      await open(page);
      await manual(page);
      const name = "저장 재시도 검사 기기";
      await field(page, "내 기기 이름").fill(name);
      await button(page, "모델명·모델번호 추가 (선택)").click();
      await field(page, "모델명·모델번호").fill("KB-1");
      await button(page, "구매일 모름").click();
      await button(page, "구매 금액 모름").click();
      await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
          const request = put.apply(this, args);
          if (args[1] === "app") {
            const tx = this.transaction;
            request.addEventListener("success", () => tx.abort(), {
              once: true,
            });
          }
          return request;
        };
      });
      await button(page, "기기 등록하기").click();
      await page.getByText(/저장하지 못했어요/).waitFor();
      await page.reload();
      assert.equal(await button(page, name + " 상세 보기").count(), 0);
      await restore(page);
      assert.equal(await field(page, "내 기기 이름").inputValue(), name);
      await button(page, "기기 등록하기").click();
      await button(page, name + " 상세 보기").waitFor();
      await waitForPanelClose(page);
      await open(page);
      await button(page, "직접 입력").waitFor();
      assert.equal(await page.getByText(prompt, { exact: true }).count(), 0);
    },
  );

  await check(
    "closing the browser tab keeps the unfinished form for a new tab in the same profile",
    async (page) => {
      const context = page.context();
      await open(page);
      await manual(page);
      await field(page, "내 기기 이름").fill("탭을 닫기 전의 마지막 입력");
      await page.close();
      const next = await context.newPage();
      next.on("pageerror", (e) => errors.push(e.message));
      await next.goto(origin);
      await restore(next);
      assert.equal(
        await field(next, "내 기기 이름").inputValue(),
        "탭을 닫기 전의 마지막 입력",
      );
      assert.equal(await field(next, "모델명·모델번호").count(), 0);
    },
  );

  await check(
    "reloading a paper receipt keeps its original image and raw fields, then clears the draft on archival",
    async (page) => {
      const bytes = Buffer.from(
        await page.evaluate(
          () => document.createElement("canvas").toDataURL().split(",")[1],
        ),
        "base64",
      );
      await open(page);
      const picking = page.waitForEvent("filechooser");
      await button(page, "영수증 파일 선택").click();
      await (
        await picking
      ).setFiles({
        name: "초안 영수증.png",
        mimeType: "image/png",
        buffer: bytes,
      });
      await button(page, "직접 입력하여 기한 확인").click();
      const name = "첨부 복구용 키보드";
      await field(page, "제품명").fill(name);
      await field(page, "구매일").fill("2024-02-");
      await field(page, "보증 기간 (개월)").fill("03");
      await page.reload();
      await restore(page);
      assert.equal(await field(page, "제품명").inputValue(), name);
      assert.equal(await field(page, "구매일").inputValue(), "2024-02-");
      assert.equal(await field(page, "보증 기간 (개월)").inputValue(), "03");
      await field(page, "구매일").fill("2024-02-01");
      await button(page, "사진 정보 저장").click();
      await button(page, name + " 사진 보기").click();
      const downloading = page.waitForEvent("download");
      await button(page, "원본 내보내기").click();
      assert.deepEqual(await readFile(await (await downloading).path()), bytes);
      await button(page, "닫기").click();
      await open(page);
      await button(page, "직접 입력").waitFor();
      assert.equal(await page.getByText(prompt, { exact: true }).count(), 0);
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/registration-draft-verification.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
} finally {
  await browser.close();
}
