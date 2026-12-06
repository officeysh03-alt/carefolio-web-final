import { launchBrowser, waitForPanelClose } from "./browser-runtime.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

// Synthetic text and searchable PDF fixtures exercise the actual input UI.
const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const errors = [];
const checks = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
const identity = (
  name = "결제 우선순위 기기",
  model = "EXACT-001",
  serial = "SERIAL-001",
) =>
  `상품명: ${name}\n모델명: ${model}\n일련번호: ${serial}\n구매일: 2026.10.01\n구매처: 합성 테스트 매장`;
const validText = `${identity()}\n합계: 1,000,000원\n할인: 100,000원\n결제 금액: 900,000원`;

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
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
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
async function startOnline(page, text) {
  await button(page, "기기 등록").first().click();
  await button(page, "온라인 영수증 텍스트").click();
  await field(page, "온라인 영수증 내용").fill(text);
  await button(page, "정보 가져오고 확인하기").click();
}
async function assertIdentity(
  page,
  {
    name = "결제 우선순위 기기",
    model = "EXACT-001",
    serial = "SERIAL-001",
  } = {},
) {
  assert.equal(await field(page, "내 기기 이름").inputValue(), name);
  assert.equal(await field(page, "모델명·모델번호").inputValue(), model);
  assert.equal(await field(page, "일련번호 (선택)").inputValue(), serial);
  assert.equal(await field(page, "구매일").inputValue(), "2026-10-01");
  assert.equal(await field(page, "구매처").inputValue(), "합성 테스트 매장");
}
async function register(page) {
  await button(page, "기기 등록하기").click();
  await waitForPanelClose(page);
}

try {
  await check(
    "actual paid amount outranks aggregate and discount without saving until registration",
    async (page) => {
      const before = await stored(page);
      await startOnline(page, validText);
      await assertIdentity(page);
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "900000");
      assert.deepEqual(await stored(page), before);
      await register(page);
      const after = await stored(page);
      assert.equal(after.devices.length, before.devices.length + 1);
      const saved = after.devices.find(
        (device) => device.name === "결제 우선순위 기기",
      );
      assert.equal(saved.price, 900000);
      assert.equal(saved.model, "EXACT-001");
      assert.equal(saved.serial, "SERIAL-001");
    },
  );

  const ambiguous = [
    {
      name: "conflicting strong payment totals retain identity and leave the amount blank",
      text: `${identity()}\n합계: 1,000,000원\n결제 금액: 900,000원\nAmount Paid: 800,000 KRW`,
    },
    {
      name: "unreadable actual payment never falls back to a weaker aggregate",
      text: `${identity()}\n합계: 1,000,000원\n최종 결제금액: 9O0,000원`,
    },
    {
      name: "aggregate with discount does not invent either a net payment or zero",
      text: `${identity()}\n합계: 1,000,000원\n할인: 100,000원`,
    },
  ];
  for (const fixture of ambiguous) {
    await check(fixture.name, async (page) => {
      const before = await stored(page);
      await startOnline(page, fixture.text);
      await assertIdentity(page);
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "");
      await page
        .getByText(/금액을 확실히 읽지 못했어요/)
        .first()
        .waitFor();
      await button(page, "기기 등록하기").click();
      await page.getByText(/구매 금액을 입력하거나/).waitFor();
      assert.deepEqual(await stored(page), before);
      await button(page, "닫기").click();
      assert.deepEqual(await stored(page), before);
    });
  }

  await check(
    "replacing a valid extraction with ambiguous new text clears its stale paid amount",
    async (page) => {
      const before = await stored(page);
      await startOnline(page, validText);
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "900000");
      await button(page, "영수증 단계로").click();
      await field(page, "온라인 영수증 내용").fill(
        `${identity("새 원문의 기기", "EXACT-NEW", "SERIAL-NEW")}\n합계: 1,000,000원\n할인: 100,000원`,
      );
      await button(page, "정보 가져오고 확인하기").click();
      await assertIdentity(page, {
        name: "새 원문의 기기",
        model: "EXACT-NEW",
        serial: "SERIAL-NEW",
      });
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "");
      await page
        .getByText(/금액을 확실히 읽지 못했어요/)
        .first()
        .waitFor();
      assert.deepEqual(await stored(page), before);
      await button(page, "닫기").click();
    },
  );

  await check(
    "reviewing a receipt draft uses its latest fields, commits only on save and leaves cancellation reversible",
    async (page) => {
      await startOnline(page, validText);
      await register(page);
      const before = await stored(page);
      const revised = validText
        .replace("2026.10.01", "2026.10.19")
        .replace("합성 테스트 매장", "변경한 매장")
        .replace("900,000원", "150,000원");
      const openReview = async () => {
        await button(page, "결제 우선순위 기기 상세 보기").click();
        await button(page, "구매 영수증").click();
        await button(page, "영수증 내용 수정").click();
        assert.equal(
          await field(page, "영수증 원문 수정").inputValue(),
          validText,
        );
        await field(page, "영수증 원문 수정").fill(revised);
        await button(page, "입력값으로 기기 정보 검토").click();
        assert.equal(await field(page, "구매일").inputValue(), "2026-10-19");
        assert.equal(await field(page, "구매처").inputValue(), "변경한 매장");
        assert.equal(
          await field(page, "구매 금액 (원)").inputValue(),
          "150000",
        );
        assert.deepEqual(await stored(page), before);
      };
      await openReview();
      await button(page, "닫기").click();
      await waitForPanelClose(page);
      await openReview();
      await button(page, "수정 내용 저장").click();
      await waitForPanelClose(page);
      await page.reload();
      const saved = (await stored(page)).devices.find(
        (d) => d.name === "결제 우선순위 기기",
      );
      assert.equal(saved.receipt.text, revised);
      assert.equal(saved.purchaseDate, "2026-10-19");
      assert.equal(saved.store, "변경한 매장");
      assert.equal(saved.price, 150000);
    },
  );

  await check(
    "conflicting purchase dates require a manual decision before a new warranty can be created",
    async (page) => {
      const before = await stored(page);
      await startOnline(
        page,
        validText.replace(
          "구매일: 2026.10.01",
          "구매일: 2025-09-09\n구매일: 2025-10-19",
        ),
      );
      assert.equal(await field(page, "구매일").inputValue(), "");
      await page.getByText(/서로 다른 구매일/).waitFor();
      await button(page, "기기 등록하기").click();
      assert.deepEqual(await stored(page), before);
      await button(page, "구매일 모름").click();
      await register(page);
      const saved = (await stored(page)).devices.find(
        (d) => d.name === "결제 우선순위 기기",
      );
      assert.equal(saved.purchaseDateUnknown, true);
      assert.equal(saved.purchaseDate, "");
      assert.ok(
        saved.warranty.length > 0 &&
          saved.warranty.every((w) => w.state === "needs-check"),
      );
    },
  );

  await check(
    "existing-device receipt review preserves the saved amount while warning about new ambiguity",
    async (page) => {
      await startOnline(page, validText);
      await register(page);
      await button(page, "결제 우선순위 기기 상세 보기").click();
      await button(page, "구매 영수증").click();
      await button(page, "영수증 내용 수정").click();
      await field(page, "영수증 원문 수정").fill(
        `${identity()}\n합계: 1,000,000원\n최종 결제금액: 9O0,000원`,
      );
      await button(page, "영수증 저장").click();
      await field(page, "영수증 원문 수정").waitFor({ state: "hidden" });
      const afterReceiptSave = await stored(page);
      const saved = afterReceiptSave.devices.find(
        (device) => device.name === "결제 우선순위 기기",
      );
      assert.equal(saved.price, 900000);
      assert.ok(saved.receipt.text.includes("9O0,000원"));
      await button(page, "영수증 내용 수정").click();
      await button(page, "입력값으로 기기 정보 검토").click();
      await field(page, "모델명·모델번호").waitFor();
      await assertIdentity(page);
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "900000");
      await page
        .getByText(/기존 값은 유지했습니다/)
        .first()
        .waitFor();
      assert.deepEqual(await stored(page), afterReceiptSave);
      await button(page, "닫기").click();
      assert.deepEqual(await stored(page), afterReceiptSave);
    },
  );
  await check(
    "a non-device replacement cannot overwrite a saved receipt through raw text, review or a direct file save",
    async (page) => {
      await startOnline(page, validText);
      await register(page);
      const before = await stored(page);
      await button(page, "결제 우선순위 기기 상세 보기").click();
      await button(page, "구매 영수증").click();
      await button(page, "영수증 내용 수정").click();
      const software =
        "상품명: 음악 편집 소프트웨어 라이선스\n구매일: 2025-08-21\n결제 금액: 52000원";
      const raw = field(page, "영수증 원문 수정");
      const rejection = page
        .getByRole("alert")
        .filter({ hasText: "전자기기 구매 영수증" });
      await raw.fill(software);
      await rejection.waitFor();
      assert.equal(await button(page, "영수증 저장").isEnabled(), false);
      assert.equal(
        await button(page, "입력값으로 기기 정보 검토").isEnabled(),
        false,
      );
      await raw.fill(validText);
      await rejection.waitFor({ state: "hidden" });
      const fixture = await page.context().newPage();
      await fixture.setContent(
        '<meta charset="utf-8"><pre>' + software + "</pre>",
      );
      const pdf = await fixture.pdf();
      await fixture.close();
      const choosing = page.waitForEvent("filechooser");
      await button(page, "영수증 파일 선택 / 교체").click();
      await (
        await choosing
      ).setFiles({
        name: "audio-license.pdf",
        mimeType: "application/pdf",
        buffer: pdf,
      });
      await page.getByText(/선택한 파일.*audio-license/).waitFor();
      await button(page, "영수증 저장").click();
      await rejection.waitFor();
      // A manually edited name must not waive rejection of the selected file.
      await raw.fill(validText);
      assert.equal(await button(page, "영수증 저장").isEnabled(), false);
      assert.equal(
        await button(page, "입력값으로 기기 정보 검토").isEnabled(),
        false,
      );
      assert.deepEqual(await stored(page), before);
      await button(page, "수정 취소").click();
      await button(page, "영수증 내용 수정").click();
      assert.equal(await raw.inputValue(), validText);
    },
  );
  await check(
    "saving a paper receipt from device editing persists only its photo and warranty details",
    async (page) => {
      await startOnline(page, validText);
      await register(page);
      const before = await stored(page);
      const original = before.devices.find((d) => d.name === "결제 우선순위 기기");
      await button(page, original.name + " 상세 보기").click();
      await button(page, "기기 정보 수정").click();
      const pendingName = "아직 저장하지 않은 별명";
      await field(page, "내 기기 이름").fill(pendingName);
      await button(page, "영수증 단계로").click();
      await button(page, "영수증 사진·PDF").click();
      const bytes = await page.screenshot({ clip: { x: 0, y: 0, width: 4, height: 4 } });
      const choosing = page.waitForEvent("filechooser");
      await button(page, "영수증 파일 선택").click();
      await (await choosing).setFiles({
        name: "manual-paper.png",
        mimeType: "image/png",
        buffer: bytes,
      });
      await button(page, "직접 입력하여 기한 확인").click();
      assert.equal(await field(page, "제품명").inputValue(), "");
      assert.equal(await field(page, "구매일").inputValue(), "");
      const details = {
        productName: "영수증에 인쇄된 키보드",
        purchaseDate: "2025-02-17",
        warrantyMonths: 24,
      };
      await field(page, "제품명").fill(details.productName);
      await field(page, "구매일").fill(details.purchaseDate);
      await field(page, "보증 기간 (개월)").fill("24");
      await page.getByText("입력한 기간 기준 예상 보증 만료일 · 2027.02.17", { exact: true }).waitFor();
      await button(page, "사진 정보 저장").click();
      assert.equal(await field(page, "내 기기 이름").inputValue(), pendingName);
      assert.equal(await field(page, "구매일").inputValue(), original.purchaseDate);
      await button(page, "닫기").click();
      await waitForPanelClose(page);
      await page.reload();
      await button(page, original.name + " 상세 보기").click();
      const after = await stored(page);
      const { receipt } = after.devices.find((d) => d.id === original.id);
      assert.equal(receipt.name, "manual-paper.png");
      assert.equal(receipt.uri, "data:image/png;base64," + bytes.toString("base64"));
      assert.equal(receipt.text, undefined);
      assert.deepEqual(receipt.paperDetails, details);
      assert.deepEqual(after, {
        ...before,
        devices: before.devices.map((device) =>
          device.id === original.id ? { ...device, receipt } : device,
        ),
      });
    },
  );
  await check(
    "archiving a paper photo preserves the device and original bytes without starting OCR",
    async (page) => {
      await startOnline(page, validText);
      await register(page);
      const findDevice = async () =>
        (await stored(page)).devices.find(
          (d) => d.name === "결제 우선순위 기기",
        );
      const { receipt: previousReceipt, ...oldFields } = await findDevice();
      assert.ok(previousReceipt.text);
      let ocrRequests = 0;
      await page.route("**/ocr/**", (route) => {
        ++ocrRequests;
        return route.abort();
      });
      await button(page, "결제 우선순위 기기 상세 보기").click();
      await button(page, "구매 영수증").click();
      const bytes = await page.screenshot({
        clip: { x: 0, y: 0, width: 4, height: 4 },
      });
      for (const [name, mimeType, buffer] of [
        ["wrong-format.jpg", "image/jpeg", bytes],
        ["broken.png", "image/png", bytes.subarray(0, 16)],
      ]) {
        const chooser = page.waitForEvent("filechooser");
        await button(page, "영수증 파일 선택 / 교체").click();
        await (await chooser).setFiles({ name, mimeType, buffer });
        const notice = page.getByText(/이미지를 열 수 없어요/).first();
        await notice.waitFor();
        assert.equal(await button(page, "사진만 보관").count(), 0);
        assert.deepEqual((await findDevice()).receipt, previousReceipt);
        await notice.waitFor({ state: "hidden" });
      }
      const choosing = page.waitForEvent("filechooser");
      await button(page, "영수증 파일 선택 / 교체").click();
      await (
        await choosing
      ).setFiles({
        name: "paper-photo.png",
        mimeType: "image/png",
        buffer: bytes,
      });
      await button(page, "사진만 보관").click();
      await page.getByText("영수증 사진을 보관했어요.", { exact: true }).waitFor();
      await button(page, "사진만 보관").waitFor({ state: "hidden" });
      await page.reload();
      const { receipt, ...newFields } = await findDevice();
      assert.deepEqual(newFields, oldFields);
      assert.equal(receipt.name, "paper-photo.png");
      assert.equal(
        receipt.uri,
        "data:image/png;base64," + bytes.toString("base64"),
      );
      assert.equal(receipt.text, undefined);
      assert.equal(ocrRequests, 0);
    },
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/receipts-verification.json",
    JSON.stringify(
      {
        checks,
        errors,
        fixtures: "synthetic text, PDF and PNG",
        imageOcrExecuted: false,
        checkedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
