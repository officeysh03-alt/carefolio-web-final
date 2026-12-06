import { launchBrowser } from "./browser-runtime.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const browser = await launchBrowser();
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const checks = [];
const errors = [];
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFz0AAAAASUVORK5CYII=",
  "base64",
);
const fakeEngine = `
const host = parent;
window.Tesseract = { createWorker: (_lang, _oem, options) => {
  const mode = host.__ocrMode;
  const raw = new Worker(options.workerPath);
  const terminate = raw.terminate.bind(raw);
  raw.terminate = () => { host.__ocrEvents.push("raw-stop"); terminate(); };
  host.__ocrEvents.push("startup");
  const api = {
    recognize: () => {
      host.__ocrEvents.push("recognize");
      if (mode === "recognition-hang") return new Promise(() => {});
      const result = { data: { text: "상품명: OCR 회복 테스트 기기\\n모델명: Galaxy S24\\n구매일: 2026.09.15\\n결제 금액: 200,000원" } };
      if (mode === "recognition-late") return new host.Promise((resolve) => { host.__lateOcrTextResolve = () => resolve(result); });
      options.logger({ status: "recognizing text", progress: 1 });
      return Promise.resolve(result);
    },
    terminate: () => {
      host.__ocrEvents.push("api-stop");
      raw.terminate();
      return mode === "termination-hang" ? new Promise(() => {}) : Promise.resolve();
    }
  };
  if (mode === "startup-error") {
    queueMicrotask(() => options.errorHandler(new Error("synthetic startup failure")));
    return new Promise(() => {});
  }
  if (mode === "startup-hang" || mode === "raw-error") return new Promise(() => {});
  host.__languageProgress = () => options.logger({ status: "loading language traineddata", progress: 0.5 });
  // Keep this controllable promise in the parent realm: the removed iframe's
  // microtask queue correctly stops, while the test must deliberately deliver
  // a late API handle after resource cleanup to exercise that defensive path.
  if (mode === "startup-late") return new host.Promise((resolve) => { host.__lateOcrResolve = () => resolve(api); });
  return Promise.resolve(api);
} };
`;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByRole("textbox", { name, exact: true });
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
async function start(page, mode = "photo") {
  await button(page, "기기 등록").first().click();
  if (mode === "label") await button(page, "제품 라벨").click();
  const choosing = page.waitForEvent("filechooser");
  await button(page, "사진 선택 / 촬영").click();
  await (
    await choosing
  ).setFiles({
    name: "synthetic-ocr.png",
    mimeType: "image/png",
    buffer: image,
  });
  await button(page, mode === "label" ? "사진에서 정보 읽기" : "제품명·구매일 읽기").click();
  await page.waitForFunction(() => window.__ocrEvents.includes("startup"));
}
async function startReceiptEditor(page) {
  await button(page, "iPhone 15 Pro 상세 보기").click();
  await button(page, "구매 영수증").click();
  const choosing = page.waitForEvent("filechooser");
  await button(page, "영수증 파일 선택 / 교체").click();
  await (await choosing).setFiles({
    name: "synthetic-editor-ocr.png",
    mimeType: "image/png",
    buffer: image,
  });
  await button(page, "제품명·구매일 읽기").click();
  await page.waitForFunction(() => window.__ocrEvents.includes("recognize"));
}
async function cleaned(page) {
  await page.waitForFunction(
    () =>
      window.__ocrEvents.includes("raw-stop") &&
      document.querySelectorAll('iframe[title="영수증 문자 인식 처리"]')
        .length === 0,
    undefined,
    { timeout: 5000 },
  );
  assert.equal(
    await page.evaluate(() => window.Worker === window.__nativeWorker),
    true,
  );
  assert.equal(page.workers().length, 0);
}
async function manual(page) {
  assert.equal(await button(page, "사진만 보관").isEnabled(), true);
  await button(page, "직접 입력하여 기한 확인").click();
  await field(page, "제품명").fill("중단 후 직접 입력하는 가상 기기");
  assert.equal(
    await field(page, "제품명").inputValue(),
    "중단 후 직접 입력하는 가상 기기",
  );
}
async function isolated(name, mode, action, startOperation = start) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1050 },
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    if (window === window.top) {
      window.__ocrEvents = [];
      window.__nativeWorker = window.Worker;
    }
  });
  await page.route("**/ocr/tesseract.min.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: fakeEngine }),
  );
  await page.route("**/ocr/worker.min.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body:
        mode === "raw-error"
          ? 'throw new Error("synthetic raw worker failure");'
          : "setInterval(() => {}, 1000);",
    }),
  );
  try {
    await page.clock.install({ time: new Date() });
    await page.goto(origin);
    await page.getByText("내 기기를 위한 작은 습관", { exact: true }).waitFor();
    await page.evaluate((value) => {
      window.__ocrMode = value;
    }, mode);
    const baseline = await stored(page);
    await startOperation(page);
    const expected = await action(page, baseline);
    assert.deepEqual(await stored(page), expected ?? baseline);
    checks.push(name);
    console.log("PASS", name);
  } finally {
    await context.close();
  }
}

try {
  await isolated(
    "startup timeout stops the raw worker and permits manual entry without saving",
    "startup-hang",
    async (page) => {
      await page.clock.fastForward(61000);
      await page.getByText(/문자 인식을 준비하는 시간이 길어 중단/).waitFor();
      await cleaned(page);
      await manual(page);
    },
  );
  await isolated(
    "recognition timeout stops the active engine and leaves the selected photo available",
    "recognition-hang",
    async (page) => {
      await page.waitForFunction(() =>
        window.__ocrEvents.includes("recognize"),
      );
      await page.clock.fastForward(61000);
      await page.getByText(/사진에서 글자를 읽는 시간이 길어 중단/).waitFor();
      await cleaned(page);
      await manual(page);
    },
  );
  await isolated(
    "a late startup handle is terminated and a later attempt can succeed",
    "startup-late",
    async (page) => {
      await page.clock.fastForward(61000);
      await page.getByText(/문자 인식을 준비하는 시간이 길어 중단/).waitFor();
      await cleaned(page);
      await page.evaluate(() => window.__lateOcrResolve());
      await page.waitForFunction(() => window.__ocrEvents.includes("api-stop"));
      assert.equal(page.workers().length, 0);
      await page.evaluate(() => {
        window.__ocrMode = "healthy";
      });
      await button(page, "제품명·구매일 읽기").click();
      await field(page, "제품명").waitFor();
      assert.equal(
        await field(page, "제품명").inputValue(),
        "OCR 회복 테스트 기기",
      );
      assert.equal(await field(page, "구매 금액 (원)").count(), 0);
      assert.equal(await field(page, "모델명·모델번호").count(), 0);
      assert.equal(await field(page, "보증 기간 (개월)").inputValue(), "");
      await page.getByText("예상 보증 만료일 · 확인 필요", {exact:true}).waitFor();
      await field(page, "제품명").fill("Galaxy S24");
      await page.getByText("국내 신품 기준 예상 보증 만료일 · 2028.09.15", {exact:true}).waitFor();
      await field(page, "보증 기간 (개월)").fill("3");
      await page.getByText("입력한 기간 기준 예상 보증 만료일 · 2026.12.15", {exact:true}).waitFor();
      await cleaned(page);
    },
  );
  await isolated(
    "a cold start can finish beyond one idle interval while language loading advances",
    "startup-late",
    async (page) => {
      await page.clock.fastForward(50000);
      await page.evaluate(() => window.__languageProgress());
      await page.clock.fastForward(20000);
      await page.evaluate(() => window.__lateOcrResolve());
      await field(page, "구매일").waitFor();
      assert.equal(await field(page, "구매일").inputValue(), "2026-09-15");
      await cleaned(page);
    },
  );
  await isolated(
    "engine errorHandler rejects startup and cleans its worker without waiting for timeout",
    "startup-error",
    async (page) => {
      await page.getByText(/문자 인식 중 오류가 발생/).waitFor();
      await cleaned(page);
      await manual(page);
    },
  );
  await isolated(
    "a raw browser worker error rejects the job and cleans every owned resource",
    "raw-error",
    async (page) => {
      await page.getByText(/문자 인식 중 오류가 발생/).waitFor();
      await cleaned(page);
      await manual(page);
    },
  );
  await isolated(
    "a non-settling API termination cannot keep the UI busy or retain a raw worker",
    "termination-hang",
    async (page) => {
      await field(page, "제품명").waitFor();
      assert.equal(
        await field(page, "제품명").inputValue(),
        "OCR 회복 테스트 기기",
      );
      await cleaned(page);
    },
  );
  await isolated(
    "switching to manual input aborts OCR and a late startup cannot overwrite the draft",
    "startup-late",
    async (page) => {
      await button(page, "직접 입력").click();
      await cleaned(page);
      await button(page, "제품 정보 입력하기").click();
      await field(page, "내 기기 이름").fill("내가 직접 입력한 가상 기기");
      await button(page, "모델명·모델번호 추가 (선택)").click();
      await field(page, "모델명·모델번호").fill("MANUAL-MODEL");
      await page.evaluate(() => window.__lateOcrResolve());
      await page.waitForFunction(() => window.__ocrEvents.includes("api-stop"));
      await page.clock.fastForward(61000);
      assert.equal(
        await field(page, "내 기기 이름").inputValue(),
        "내가 직접 입력한 가상 기기",
      );
      assert.equal(
        await field(page, "모델명·모델번호").inputValue(),
        "MANUAL-MODEL",
      );
      assert.equal(await field(page, "구매 금액 (원)").inputValue(), "");
      await cleaned(page);
    },
  );
  await isolated(
    "closing registration aborts startup immediately and leaves no running worker",
    "startup-hang",
    async (page) => {
      await button(page, "닫기").click();
      await cleaned(page);
      assert.equal(await field(page, "내 기기 이름").count(), 0);
      await button(page, "기기 등록").first().click();
      await button(page, "새로 작성").click();
      await button(page, "직접 입력").click();
      await button(page, "제품 정보 입력하기").click();
      await field(page, "내 기기 이름").fill("닫은 후 다시 등록 가능한 가상 기기");
    },
  );
  await isolated(
    "editing label text aborts recognition and preserves the manual draft after a late OCR result",
    "recognition-late",
    async (page) => {
      await page.waitForFunction(() => window.__ocrEvents.includes("recognize"));
      const manualText = "제품명: 내가 직접 고친 라벨\n모델명: MANUAL-LABEL-001";
      await field(page, "제품 라벨 내용").fill(manualText);
      await cleaned(page);
      assert.equal(await button(page, "라벨 내용 가져오고 확인하기").isEnabled(), true);
      await page.evaluate(() => window.__lateOcrTextResolve());
      await page.clock.fastForward(61000);
      assert.equal(await field(page, "제품 라벨 내용").inputValue(), manualText);
      assert.equal(await field(page, "내 기기 이름").count(), 0);
      await cleaned(page);
    },
    (page) => start(page, "label"),
  );
  await isolated(
    "cancelling a paper receipt review aborts recognition and discards late suggestions",
    "recognition-late",
    async (page) => {
      assert.equal(await button(page, "사진만 보관").isEnabled(), true);
      await button(page, "수정 취소").click();
      await cleaned(page);
      await page.evaluate(() => window.__lateOcrTextResolve());
      await page.clock.fastForward(61000);
      assert.equal(await field(page, "제품명").count(), 0);
      assert.equal(await button(page, "사진만 보관").count(), 0);
      await cleaned(page);
    },
    startReceiptEditor,
  );
  await isolated(
    "corrected paper OCR fields and original bytes persist as evidence on an existing device",
    "healthy",
    async (page, baseline) => {
      await field(page, "제품명").waitFor();
      assert.equal(await field(page, "제품명").inputValue(), "OCR 회복 테스트 기기");
      assert.equal(await field(page, "구매일").inputValue(), "2026-09-15");
      assert.equal(await field(page, "보증 기간 (개월)").inputValue(), "");
      for (const label of ["내 기기 이름", "구매처", "모델명·모델번호", "구매 금액 (원)"]) {
        assert.equal(await field(page, label).count(), 0, label);
      }
      const details = {
        productName: "수정한 유선 헤드셋",
        purchaseDate: "2025-01-31",
        warrantyMonths: 1,
      };
      await field(page, "제품명").fill(details.productName);
      await field(page, "구매일").fill(details.purchaseDate);
      await field(page, "보증 기간 (개월)").fill("1");
      const expectedExpiry = "입력한 기간 기준 예상 보증 만료일 · 2025.02.28";
      await page.getByText(expectedExpiry, { exact: true }).waitFor();
      assert.deepEqual(await stored(page), baseline);
      await button(page, "사진 정보 저장").click();
      await page.getByText("영수증 사진을 보관했어요.", { exact: true }).waitFor();
      await page.reload();
      await button(page, "iPhone 15 Pro 상세 보기").click();
      await button(page, "구매 영수증").click();
      const downloading = page.waitForEvent("download");
      await button(page, "원본 내보내기").click();
      const downloaded = await downloading;
      assert.deepEqual(await readFile(await downloaded.path()), image);
      await button(page, "영수증 내용 수정").click();
      await button(page, "사진 정보 수정").click();
      assert.equal(await field(page, "제품명").inputValue(), details.productName);
      assert.equal(await field(page, "구매일").inputValue(), details.purchaseDate);
      assert.equal(await field(page, "보증 기간 (개월)").inputValue(), "1");
      await page.getByText(expectedExpiry, { exact: true }).waitFor();

      const original = baseline.devices.find((d) => d.name === "iPhone 15 Pro");
      const { receipt } = (await stored(page)).devices.find((d) => d.id === original.id);
      assert.equal(receipt.name, "synthetic-editor-ocr.png");
      assert.equal(receipt.uri, "data:image/png;base64," + image.toString("base64"));
      assert.equal(receipt.text, undefined);
      assert.deepEqual(receipt.paperDetails, details);
      return {
        ...baseline,
        devices: baseline.devices.map((device) =>
          device.id === original.id ? { ...device, demo: false, receipt } : device,
        ),
      };
    },
    startReceiptEditor,
  );
  assert.deepEqual(errors, []);
  await mkdir("qa", { recursive: true });
  await writeFile(
    "qa/ocr-recovery-verification.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
} finally {
  await browser.close();
}
