import { launchBrowser } from "./browser-runtime.mjs";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";

// This generates synthetic fixtures only. Passing this smoke check is not a
// measurement of OCR accuracy on real receipts.
const root = path.resolve(import.meta.dirname, "..");
const base = path.join(root, "qa", "image-evaluation-smoke");
const unique = randomUUID();
const directory = path.join(base, unique);
const checks = [];
const errors = [];
const origin = process.env.CAREFOLIO_TEST_URL ?? "http://127.0.0.1:8082";
const marker = "SYNTHETIC PRIVATE IMAGE MARKER";
const transcription = `온라인 구매 영수증\n${marker}\n구매처: Samsung Store\n상품명: Galaxy Book Image Check\n구매일: 2026.09.15\n결제 금액: 1,250,000원`;

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
async function runCLI(input, output, includeSamples = false) {
  const args = [
    "--experimental-strip-types",
    path.join(root, "scripts", "evaluate-receipt-images.mjs"),
    input,
    output,
  ];
  if (includeSamples) args.push("--include-samples");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, CAREFOLIO_TEST_URL: origin },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("이미지 평가 CLI 검증 시간을 초과했습니다."));
    }, 180000);
    child.stdout.on("data", (data) => {
      stdout += data.toString();
    });
    child.stderr.on("data", (data) => {
      stderr += data.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}
async function check(name, action) {
  await action();
  checks.push(name);
  console.log("PASS", name);
}
function noRawData(summary) {
  const text = JSON.stringify(summary);
  assert.equal(text.includes(marker), false);
  assert.equal(text.includes(transcription), false);
  assert.equal(text.includes("data:image/"), false);
  assert.equal(
    /"(?:recognizedText|groundTruthText|groundTruth|base64|imageData|dataUrl)"\s*:/.test(
      text,
    ),
    false,
  );
}
async function manifest(name, rows) {
  const location = path.join(directory, name);
  await writeFile(location, JSON.stringify({ version: 1, rows }, null, 2));
  return location;
}

await mkdir(directory, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 650 },
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(
    `<html lang="ko"><body style="margin:0;padding:45px;background:#fff;color:#111;font:34px/1.65 'Malgun Gothic',sans-serif"><div style="font-size:38px;font-weight:700">온라인 구매 영수증</div><div>${marker}</div><div>구매처: Samsung Store</div><div>상품명: Galaxy Book Image Check</div><div>구매일: 2026.09.15</div><div>결제 금액: 1,250,000원</div></body></html>`,
  );
  await page.screenshot({ path: path.join(directory, "image.png") });
  await page.close();
} finally {
  await browser.close();
}

const goodRow = {
  id: "SYNTHETIC-IMAGE-001",
  sample: true,
  inputMethod: "receipt",
  image: "image.png",
  groundTruth: { purchaseDate: "2026-09-15", price: 1250000 },
  groundTruthText: transcription,
};
const goodManifest = await manifest("single.json", [goodRow]);
const goodOutput = path.join(directory, "single-result.json");

await check(
  "synthetic image rows are excluded by default without generating a result",
  async () => {
    const output = path.join(directory, "excluded-result.json");
    const result = await runCLI(goodManifest, output);
    assert.notEqual(result.code, 0);
    assert.equal(await exists(output), false);
    assert.equal(
      result.stdout.includes(marker) || result.stderr.includes(marker),
      false,
    );
  },
);
await check(
  "explicit synthetic mode executes local image OCR and returns aggregate-only metrics",
  async () => {
    const result = await runCLI(goodManifest, goodOutput, true);
    assert.equal(result.code, 0, result.stderr);
    const summary = JSON.parse(await readFile(goodOutput, "utf8"));
    assert.equal(summary.imageOcrExecuted, true);
    assert.equal(summary.attemptedRows, 1);
    assert.equal(summary.recognizedRows, 1);
    assert.equal(summary.failedRows, 0);
    assert.equal(summary.realRows, 0);
    assert.equal(summary.includedSampleRows, 1);
    noRawData(summary);
  },
);
await check(
  "a missing image remains in populated-field denominators as a failure",
  async () => {
    const input = await manifest("with-missing.json", [
      goodRow,
      {
        ...goodRow,
        id: "SYNTHETIC-MISSING-002",
        image: "missing-image.png",
      },
    ]);
    const output = path.join(directory, "with-missing-result.json");
    const result = await runCLI(input, output, true);
    assert.equal(result.code, 2, result.stderr);
    const summary = JSON.parse(await readFile(output, "utf8"));
    assert.equal(summary.failedRows, 1);
    assert.equal(summary.endToEndFields.purchaseDate.support, 2);
    assert.ok(summary.endToEndFields.purchaseDate.correct <= 1);
    assert.ok(summary.endToEndFields.purchaseDate.accuracy <= 0.5);
    noRawData(summary);
  },
);
await check(
  "input manifests and existing output results cannot be overwritten",
  async () => {
    const sourceBefore = await readFile(goodManifest);
    const inputOverwrite = await runCLI(goodManifest, goodManifest, true);
    assert.notEqual(inputOverwrite.code, 0);
    assert.deepEqual(await readFile(goodManifest), sourceBefore);
    const outputBefore = await readFile(goodOutput);
    const outputOverwrite = await runCLI(goodManifest, goodOutput, true);
    assert.notEqual(outputOverwrite.code, 0);
    assert.deepEqual(await readFile(goodOutput), outputBefore);
  },
);
await check(
  "an image outside the manifest directory is refused without reading or leaking its payload",
  async () => {
    const outsideName = `outside-${unique}.png`;
    const privatePayload = "OUTSIDE FILE MUST NOT LEAK ITS PRIVATE CONTENT";
    await writeFile(path.join(base, outsideName), privatePayload);
    const input = await manifest("traversal.json", [
      { ...goodRow, image: `../${outsideName}` },
    ]);
    const output = path.join(directory, "traversal-result.json");
    const result = await runCLI(input, output, true);
    assert.equal(result.code, 2, result.stderr);
    const summary = JSON.parse(await readFile(output, "utf8"));
    assert.equal(summary.imageOcrExecuted, false);
    assert.equal(summary.recognizedRows, 0);
    assert.equal(summary.failedRows, 1);
    assert.equal(summary.failures[0].code, "IMAGE_PATH_OUTSIDE_MANIFEST");
    noRawData(summary);
    assert.equal(
      result.stdout.includes(privatePayload) ||
        result.stderr.includes(privatePayload),
      false,
    );
  },
);
assert.deepEqual(errors, []);
await writeFile(
  path.join(root, "qa", "image-evaluation-verification.json"),
  JSON.stringify(
    {
      checks,
      errors,
      fixtures: "synthetic screenshot only",
      realReceipts: 0,
      researchSmokeOnly: true,
      checkedAt: new Date().toISOString(),
    },
    null,
    2,
  ),
);
